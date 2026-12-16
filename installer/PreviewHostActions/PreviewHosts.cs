using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;

namespace ModelPreviewer.Installer
{
    internal sealed class PreviewHost
    {
        internal PreviewHost(int pid, DateTime startedUtc)
        {
            Pid = pid;
            StartedUtc = startedUtc;
        }

        internal int Pid { get; }
        internal DateTime StartedUtc { get; }
    }

    internal sealed class PreviewHosts
    {
        private static readonly Guid HandlerClsid = new Guid("8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B");
        private const int TokenSessionId = 12;
        private readonly string systemHost = Path.Combine(Environment.SystemDirectory, "prevhost.exe");
        private readonly string userSid;
        private readonly int session;

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CommandLineToArgvW(string commandLine, out int count);

        [DllImport("kernel32.dll")]
        private static extern IntPtr LocalFree(IntPtr memory);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetTokenInformation(IntPtr token, int informationClass, out int value, int length, out int written);

        internal PreviewHosts()
        {
            // MSI 执行阶段可能位于服务进程；安装用户的有效令牌才是会话归属依据。
            using (var identity = WindowsIdentity.GetCurrent())
            {
                userSid = identity.User.Value;
                if (!GetTokenInformation(identity.Token, TokenSessionId, out session, sizeof(int), out _))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "无法查明安装用户的登录会话。");
            }
        }

        internal IReadOnlyList<PreviewHost> Find()
        {
            var matches = new List<PreviewHost>();
            // WMI 的字段投影不保留调用 GetOwnerSid 所需的完整实例。
            var query = new ObjectQuery(FormattableString.Invariant(
                $"SELECT * FROM Win32_Process WHERE Name='prevhost.exe' AND SessionId={session}"));
            var options = new EnumerationOptions { ReturnImmediately = true, Rewindable = false, Timeout = TimeSpan.FromSeconds(2) };
            using (var searcher = new ManagementObjectSearcher(new ManagementScope(@"root\cimv2"), query, options))
            using (var instances = searcher.Get())
            {
                foreach (ManagementObject instance in instances)
                using (instance)
                {
                    var pid = (int)(uint)instance["ProcessId"];
                    try
                    {
                        var image = instance["ExecutablePath"] as string;
                        var command = instance["CommandLine"] as string;
                        if (image != null && !string.Equals(image, systemHost, StringComparison.OrdinalIgnoreCase)) continue;
                        if (command != null && !IsDedicated(systemHost, command, systemHost)) continue;

                        using (var owner = instance.InvokeMethod("GetOwnerSid", null, null))
                        {
                            if ((uint)owner["ReturnValue"] != 0)
                                throw new InvalidOperationException("无法核验进程用户。");
                            if (!string.Equals(userSid, owner["Sid"] as string, StringComparison.OrdinalIgnoreCase)) continue;
                        }

                        if (!IsDedicated(image, command, systemHost))
                            throw new InvalidOperationException("无法核验预览宿主的可执行文件和预览扩展标识。");
                        var started = ManagementDateTimeConverter.ToDateTime((string)instance["CreationDate"]).ToUniversalTime();
                        matches.Add(new PreviewHost(pid, started));
                    }
                    catch (Exception error) when (error is ManagementException || error is InvalidOperationException || error is ArgumentException)
                    {
                        if (!IsRunning(pid)) continue;
                        throw new InvalidOperationException($"无法核验预览宿主 PID {pid}：{error.Message}", error);
                    }
                }
            }
            return matches;
        }

        internal static bool IsDedicated(string image, string command, string expectedImage)
        {
            if (!string.Equals(image, expectedImage, StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(command)) return false;
            var args = CommandLineToArgvW(command, out var count);
            if (args == IntPtr.Zero) return false;
            try
            {
                if (count != 3) return false;
                string Arg(int index) => Marshal.PtrToStringUni(Marshal.ReadIntPtr(args, index * IntPtr.Size));
                return string.Equals(Arg(0), expectedImage, StringComparison.OrdinalIgnoreCase)
                    && Guid.TryParse(Arg(1), out var clsid) && clsid == HandlerClsid
                    && string.Equals(Arg(2), "-Embedding", StringComparison.OrdinalIgnoreCase);
            }
            finally { LocalFree(args); }
        }

        internal static bool SameInstance(DateTime expectedUtc, DateTime actualUtc, int expectedSession, int actualSession) =>
            expectedSession == actualSession && Math.Abs((expectedUtc - actualUtc).Ticks) < 10;

        internal static void CloseBeforeInstall(IReadOnlyList<PreviewHost> pending, Func<IReadOnlyList<PreviewHost>> find,
            Action<PreviewHost, TimeSpan> stop, TimeSpan timeout)
        {
            if (pending.Count == 0) return;
            var elapsed = Stopwatch.StartNew();
            while (pending.Count != 0)
            {
                foreach (var target in pending)
                {
                    var remaining = timeout - elapsed.Elapsed;
                    if (remaining <= TimeSpan.Zero) throw new TimeoutException($"预览宿主 PID {target.Pid} 未能及时退出。");
                    stop(target, remaining);
                }

                var found = find();
                var settle = timeout - elapsed.Elapsed;
                if (settle <= TimeSpan.Zero)
                    throw new TimeoutException($"无法确认预览宿主已退出：PID {string.Join(", ", (found.Count == 0 ? pending : found).Select(p => p.Pid))}。");
                // 留一个短间隔给资源管理器重新启动宿主；瞬时空列表不代表已经结束。
                Thread.Sleep(Math.Min(150, (int)Math.Ceiling(settle.TotalMilliseconds)));
                pending = find();
            }
        }

        internal void Stop(PreviewHost target, TimeSpan remaining, Action<string> log)
        {
            Process process;
            try { process = Process.GetProcessById(target.Pid); }
            catch (ArgumentException) { log($"预览宿主 PID {target.Pid} 已退出。"); return; }

            using (process)
            {
                try
                {
                    // 固定已核验实例的句柄，再比较启动时间和会话，避免结束复用该 PID 的进程。
                    _ = process.SafeHandle;
                    if (!SameInstance(target.StartedUtc, process.StartTime.ToUniversalTime(), session, process.SessionId))
                    {
                        log($"不关闭 PID {target.Pid}：原有的预览宿主实例已更换。");
                        return;
                    }
                    if (!process.HasExited) process.Kill();
                    if (!process.WaitForExit((int)Math.Ceiling(remaining.TotalMilliseconds)))
                        throw new TimeoutException("等待退出超时。");
                }
                catch (Exception error) when (error is InvalidOperationException || error is Win32Exception || error is TimeoutException)
                {
                    if (IsRunning(target.Pid))
                        throw new InvalidOperationException($"无法关闭预览宿主 PID {target.Pid}：{error.Message}", error);
                }
                log($"预览宿主 PID {target.Pid} 已退出。");
            }
        }

        private static bool IsRunning(int pid)
        {
            try { using (var process = Process.GetProcessById(pid)) return !process.HasExited; }
            catch (ArgumentException) { return false; }
            catch (InvalidOperationException) { return false; }
            catch (Win32Exception) { return true; }
        }
    }
}
