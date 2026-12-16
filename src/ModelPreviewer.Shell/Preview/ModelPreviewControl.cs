using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using ModelPreviewer.Shell.Hosting;
using SharpShell.SharpPreviewHandler;

namespace ModelPreviewer.Shell.Preview
{
    /// <summary>
    /// Hosts the WebView2 control that renders the three.js viewer, with a status
    /// label for the "loading" and error states. Created and returned by
    /// ModelPreviewHandler.DoPreview.
    /// </summary>
    public class ModelPreviewControl : PreviewHandlerControl
    {
        internal static readonly Color PreviewBackground = Color.FromArgb(28, 28, 28);
        private WebView2 webView;
        private readonly Panel browserSurface = new Panel { Dock = DockStyle.Fill, BackColor = PreviewBackground };
        private readonly Panel statusPanel = new Panel { Dock = DockStyle.Fill, BackColor = PreviewBackground };
        private readonly System.Windows.Forms.Timer stageTimer = new System.Windows.Forms.Timer { Interval = 120 };
        private readonly System.Windows.Forms.Timer renderTimer = new System.Windows.Forms.Timer { Interval = 250 };
        private readonly RotationCursorDrag rotationCursor = new RotationCursorDrag();
        private readonly Stopwatch renderWait = new Stopwatch();
        private readonly PreviewRenderRecovery recovery;
        private readonly string sessionId = Guid.NewGuid().ToString("N");
        private CancellationTokenSource browserLifetime;
        private InteractiveModelResources resources;
        private string modelPath;
        private string rendererFailure;
        private int request;
        private bool started;
        private bool disposed;
        private string pendingStage;
        internal bool Failed { get; private set; }
        internal bool UsesHardware => recovery.Accelerated;
        private readonly Label statusLabel = new Label
        {
            Dock = DockStyle.Fill,
            Text = "正在初始化 3D 渲染器…",
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 12F),
            BackColor = PreviewBackground,
            ForeColor = Color.White,
        };

        private const uint RootWindow = 2;

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsIconic(IntPtr hwnd);

        public ModelPreviewControl() : this(true) { }

        internal ModelPreviewControl(bool accelerated)
        {
            recovery = new PreviewRenderRecovery(accelerated);
            BackColor = PreviewBackground;
            browserSurface.Region = new Region(Rectangle.Empty);
            CreateBrowser();
            statusPanel.Controls.Add(statusLabel);
            Controls.Add(browserSurface);
            Controls.Add(statusPanel);
            statusPanel.BringToFront();
            stageTimer.Tick += (sender, args) =>
            {
                stageTimer.Stop();
                statusLabel.Text = pendingStage;
            };
            renderTimer.Tick += WatchRenderer;
        }

        private void CreateBrowser()
        {
            webView = new WebView2 { Dock = DockStyle.Fill, BackColor = PreviewBackground, DefaultBackgroundColor = PreviewBackground };
            browserSurface.Controls.Add(webView);
        }

        private void SetStage(string message)
        {
            pendingStage = message;
            stageTimer.Stop();
            stageTimer.Start();
        }

        /// <summary>Shows a message in the status label (used for errors).</summary>
        public void ShowError(string message)
        {
            stageTimer.Stop();
            if (browserSurface.Region == null) browserSurface.Region = new Region(Rectangle.Empty);
            statusLabel.Text = message;
            statusPanel.Show();
        }

        public void LoadModel(string filePath)
        {
            rotationCursor.Stop();
            modelPath = filePath;
            request++;
            recovery.FirstFramePending = false;
            if (recovery.RuntimeReady) SendSelection();
            else if (!started) Initialize();
            UpdateRenderWatch();
        }

        internal void UnloadModel()
        {
            rotationCursor.Stop();
            modelPath = null;
            request++;
            recovery.FirstFramePending = false;
            resources?.Clear();
            stageTimer.Stop();
            if (recovery.RuntimeReady) SendSelection();
            UpdateRenderWatch();
        }

        private void SendSelection()
        {
            if (Failed || rendererFailure != null) return;
            var id = request.ToString(CultureInfo.InvariantCulture);
            if (modelPath == null)
            {
                PostMessage("{\"type\":\"preview-clear\",\"request\":" + id + "}");
                return;
            }
            var url = resources.Select(request, modelPath);
            if (PostMessage("{\"type\":\"preview-open\",\"request\":" + id + ",\"model\":\"" + url + "\"}"))
                PreviewLog.Info($"窗格 {sessionId} 选择 {id}，WebView HWND=0x{webView.Handle.ToInt64():X}：{modelPath}");
        }

        private bool PostMessage(string json)
        {
            try
            {
                var core = webView?.CoreWebView2;
                if (core == null)
                {
                    RendererFailed("3D 预览进程已退出。");
                    return false;
                }
                core.PostWebMessageAsJson(json);
                return true;
            }
            catch (Exception error) when (error is InvalidOperationException || error is COMException)
            {
                PreviewLog.Error("发送预览消息", error);
                RendererFailed("3D 预览进程未响应或已退出。");
                return false;
            }
        }

        private void ReportRotation(string type, int selection, int gesture, Point motion = default)
        {
            PostMessage(FormattableString.Invariant($"{{\"type\":\"{type}\",\"request\":{selection},\"gesture\":{gesture},\"dx\":{motion.X},\"dy\":{motion.Y}}}"));
        }

        private void SendVisibility()
        {
            if (recovery?.RuntimeReady != true || Failed || disposed || rendererFailure != null) return;
            PostMessage(Visible
                ? "{\"type\":\"preview-visibility\",\"visible\":true}"
                : "{\"type\":\"preview-visibility\",\"visible\":false}");
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            if (!Visible) rotationCursor?.Stop();
            SendVisibility();
            UpdateRenderWatch();
        }

        private void UpdateRenderWatch()
        {
            if (disposed || recovery == null) return;
            renderWait.Reset();
            var active = !Failed && Visible && modelPath != null;
            renderTimer.Enabled = active && (rendererFailure != null || recovery.TimeoutMs(active) > 0);
        }

        private void RendererFailed(string message)
        {
            rotationCursor.Stop();
            rendererFailure = message;
            UpdateRenderWatch();
        }

        private void WatchRenderer(object sender, EventArgs e)
        {
            if (!IsHandleCreated || !Visible || ClientSize.Width <= 0 || ClientSize.Height <= 0 || IsIconic(GetAncestor(Handle, RootWindow)))
            {
                renderWait.Reset();
                return;
            }

            var failure = rendererFailure;
            if (failure == null)
            {
                var timeout = recovery.TimeoutMs(modelPath != null);
                if (timeout == 0) { renderTimer.Stop(); return; }
                if (!renderWait.IsRunning) renderWait.Start();
                if (renderWait.ElapsedMilliseconds < timeout) return;
                failure = recovery.ContextLost ? "WebGL 上下文未恢复" : recovery.RuntimeReady ? "等待 3D 首帧超时" : "初始化 3D 渲染器超时";
            }

            if (!recovery.TryUseSoftware()) { Fail(failure); return; }
            PreviewLog.Info($"窗格 {sessionId} 改用兼容渲染：{failure}。");
            RestartRenderer("正在改用兼容渲染器…");
        }

        private void RestartRenderer(string message)
        {
            renderTimer.Stop();
            rendererFailure = null;
            ShowError(message);
            CloseBrowser();
            CreateBrowser();
            Initialize();
        }

        private void SwitchRenderer(bool software, CancellationToken cancellation)
        {
            // 在 WebView2 消息回调之外释放旧宿主；旧回调随浏览器一起失效。
            BeginInvoke(new Action(() =>
            {
                if (cancellation.IsCancellationRequested || disposed || Failed || rendererFailure != null || !IsHandleCreated) return;
                if (modelPath == null || !Visible || IsIconic(GetAncestor(Handle, RootWindow)) || !recovery.TrySelectSoftware(software))
                {
                    PostMessage("{\"type\":\"preview-renderer-mode-unchanged\"}");
                    return;
                }
                var mode = software ? "软件渲染" : "硬件渲染";
                PreviewLog.Info($"窗格 {sessionId} 手动切换到{mode}。");
                RestartRenderer($"正在切换到{mode}…");
            }));
        }

        private void Fail(string message)
        {
            Failed = true;
            renderTimer.Stop();
            CloseBrowser();
            ShowError(message);
        }

        private async void Initialize()
        {
            started = true;
            browserLifetime = new CancellationTokenSource();
            var cancellation = browserLifetime.Token;
            var browser = webView;
            UpdateRenderWatch();
            try
            {
                var host = new WebView2Host(browser, UsesHardware);
                var preferences = PreviewSettingsStore.ReadAsync();
                await host.InitializeAsync(cancellation);
                var settings = await preferences;
                cancellation.ThrowIfCancellationRequested();
                var core = browser.CoreWebView2;
                resources = new InteractiveModelResources(core);
                PreviewLog.Info($"窗格 {sessionId} 初始化 WebView2，浏览器 PID={core.BrowserProcessId}，WebGL 首选={(UsesHardware ? "硬件" : "软件")}。");

                core.NavigationCompleted += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested) return;
                    PreviewLog.Info($"NavigationCompleted: success={e.IsSuccess} httpStatus={e.HttpStatusCode}"
                        + (e.IsSuccess ? string.Empty : " webError=" + e.WebErrorStatus));
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        RendererFailed("无法载入 3D 预览页面：" + e.WebErrorStatus);
                };
                core.ProcessFailed += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested) return;
                    PreviewLog.Info("WebView2 进程异常：" + e.ProcessFailedKind);
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                        RendererFailed("3D 预览进程未响应或已退出。");
                };
                core.WebMessageReceived += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested || Failed || rendererFailure != null || !host.IsViewerPage(e.Source)) return;
                    var json = e.WebMessageAsJson;
                    var message = PreviewSettings.ReadViewerMessage(json);
                    if (message == null) return;
                    var type = message.Type;
                    var messageRequest = message.Request;
                    var software = message.Software;
                    if (type == "preview-runtime-ready" && !recovery.RuntimeReady)
                    {
                        recovery.RuntimeReady = true;
                        recovery.ActualSoftware = software;
                        PreviewLog.Info($"窗格 {sessionId} Viewer：{json}");
                        UpdateRenderWatch();
                        SendVisibility();
                        SendSelection();
                        return;
                    }
                    if (type == "preview-renderer-mode" && recovery.RuntimeReady && software.HasValue && IsHandleCreated)
                    {
                        SwitchRenderer(software.Value, cancellation);
                        return;
                    }
                    if (type == "webgl-context-lost" || type == "webgl-context-restored")
                    {
                        recovery.ContextLost = type == "webgl-context-lost";
                        PreviewLog.Info("Viewer：" + json);
                        UpdateRenderWatch();
                        return;
                    }
                    if (type == "preview-renderer-error" && (!recovery.RuntimeReady || messageRequest == request))
                    {
                        PreviewLog.Info("Viewer：" + json);
                        RendererFailed(recovery.RuntimeReady ? "3D 渲染失败。" : "无法初始化 3D 渲染器。");
                        return;
                    }
                    if (messageRequest != request || modelPath == null) return;
                    if (type == "preview-rotation-probe" && message.Gesture > 0)
                    {
                        ReportRotation(IsHandleCreated && Visible ? "preview-rotation-ready" : "preview-rotation-unavailable", request, message.Gesture);
                        return;
                    }
                    if (type == "preview-rotation-start" && message.Gesture > 0)
                    {
                        var id = message.Gesture;
                        var selection = request;
                        if (!IsHandleCreated || !Visible)
                        {
                            ReportRotation("preview-rotation-unavailable", selection, id);
                            return;
                        }
                        rotationCursor.Start(id, GetAncestor(Handle, RootWindow), new Point(message.Dx, message.Dy), motion =>
                            ReportRotation(motion.HasValue ? "preview-rotation-delta" : "preview-rotation-unavailable", selection, id, motion.GetValueOrDefault()));
                        return;
                    }
                    if (type == "preview-rotation-end" && message.Gesture > 0)
                    {
                        rotationCursor.Stop(message.Gesture);
                        return;
                    }
                    var updated = message.Settings;
                    if (updated != null) PreviewSettingsStore.Queue(updated);
                    else if (json.Length <= 4096) PreviewLog.Info("Viewer：" + json);
                    switch (type)
                    {
                        case "preview-reading": SetStage("正在读取模型文件…"); break;
                        case "preview-parsing": SetStage("正在解析模型与资源…"); break;
                        case "preview-preparing": SetStage("正在准备 3D 场景…"); break;
                        case "preview-rendering":
                            recovery.FirstFramePending = true;
                            UpdateRenderWatch();
                            SetStage("正在渲染首帧…");
                            break;
                        case "preview-ready":
                        case "error":
                            recovery.FirstFramePending = false;
                            UpdateRenderWatch();
                            stageTimer.Stop();
                            browserSurface.Region = null;
                            statusPanel.Hide();
                            if (type == "preview-ready") PreviewLog.Info($"窗格 {sessionId} 选择 {request} 首帧已显示。");
                            break;
                    }
                };

                host.NavigateSession(settings);
            }
            catch (WebView2RuntimeNotFoundException ex)
            {
                if (cancellation.IsCancellationRequested) return;
                PreviewLog.Error("LoadModel (no WebView2 runtime)", ex);
                Fail("找不到 WebView2 Runtime。请安装后重新选择模型。");
            }
            catch (Exception ex)
            {
                if (cancellation.IsCancellationRequested) return;
                PreviewLog.Error("LoadModel", ex);
                RendererFailed("无法启动 3D 预览：" + ex.Message);
            }
        }

        private void CloseBrowser()
        {
            rotationCursor.Stop();
            browserLifetime?.Cancel();
            browserLifetime?.Dispose();
            browserLifetime = null;
            try { resources?.Dispose(); }
            catch (Exception error) when (error is InvalidOperationException || error is COMException)
            { PreviewLog.Error("关闭模型资源处理器", error); }
            resources = null;
            var browser = webView;
            webView = null;
            try { browser?.Dispose(); }
            catch (Exception error) { PreviewLog.Error("关闭 WebView2", error); }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed)
            {
                disposed = true;
                PreviewSettingsStore.Flush();
                CloseBrowser();
                rotationCursor.Dispose();
                renderTimer.Dispose();
                stageTimer.Dispose();
                statusPanel.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
