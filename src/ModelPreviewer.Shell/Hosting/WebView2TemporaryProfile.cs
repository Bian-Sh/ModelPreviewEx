using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace ModelPreviewer.Shell.Hosting
{
    internal sealed class WebView2TemporaryProfile
    {
        private const int CleanupAttempts = 45;
        private const int CleanupIntervalMs = 350;
        private readonly DirectoryInfo root = new DirectoryInfo(Path.GetTempPath());
        private readonly DirectoryInfo folder;

        public WebView2TemporaryProfile()
        {
            var path = Path.Combine(root.FullName, "ModelPreviewer_wv2_" + Guid.NewGuid().ToString("N"));
            if (Directory.Exists(path) || File.Exists(path)) throw new IOException("预览临时目录已存在。");
            folder = Directory.CreateDirectory(path);
        }

        public string FullName => folder.FullName;

        public void RemoveAfterExit(CoreWebView2Environment environment)
        {
            var processes = new List<Process>();
            try
            {
                if (environment != null)
                {
                    if (!string.Equals(new DirectoryInfo(environment.UserDataFolder).FullName, FullName, StringComparison.OrdinalIgnoreCase))
                        return;

                    // 进程列表与句柄必须在宿主线程取得；关闭窗体后该线程可能已退出消息循环。
                    foreach (var info in environment.GetProcessInfos())
                    {
                        Process process;
                        try { process = Process.GetProcessById(info.ProcessId); }
                        catch (ArgumentException) { continue; }
                        processes.Add(process);
                        if (!process.HasExited) _ = process.SafeHandle;
                    }
                }
            }
            catch (Exception error) when (error is COMException || error is InvalidOperationException ||
                error is NotImplementedException || error is Win32Exception || error is ArgumentException)
            {
                foreach (var process in processes) process.Dispose();
                PreviewLog.Error("确认 WebView2 临时目录已停用", error);
                return;
            }
            _ = Task.Run(() => RemoveAsync(processes));
        }

        private async Task RemoveAsync(List<Process> processes)
        {
            try
            {
                Exception removeError = null;
                for (int attempt = 0; attempt < CleanupAttempts; attempt++)
                {
                    if (processes.All(process => process.HasExited))
                    {
                        try
                        {
                            folder.Refresh();
                            if (!folder.Exists) return;
                            var parent = folder.Parent;
                            if (parent == null || !string.Equals(parent.FullName.TrimEnd('\\'), root.FullName.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase) ||
                                IsIndirect(parent) || IsIndirect(folder)) return;
                            Directory.Delete(folder.FullName, recursive: true);
                            return;
                        }
                        catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
                        {
                            removeError = error;
                        }
                    }
                    await Task.Delay(CleanupIntervalMs).ConfigureAwait(false);
                }
                var reason = removeError == null ? "浏览器进程未全部退出" : removeError.Message;
                PreviewLog.Info($"WebView2 临时目录已保留：{FullName}；{reason}");
            }
            catch (Exception error) when (error is InvalidOperationException || error is Win32Exception)
            {
                PreviewLog.Error("回收 WebView2 临时目录", error);
            }
            finally
            {
                foreach (var process in processes) process.Dispose();
            }
        }

        private static bool IsIndirect(DirectoryInfo directory) => (directory.Attributes & FileAttributes.ReparsePoint) != 0;
    }
}
