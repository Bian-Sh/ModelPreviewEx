using System;
using System.Drawing;
using System.Globalization;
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
        private readonly WebView2 webView = new WebView2 { Dock = DockStyle.Fill, BackColor = PreviewBackground, DefaultBackgroundColor = PreviewBackground };
        private readonly Panel browserSurface = new Panel { Dock = DockStyle.Fill, BackColor = PreviewBackground };
        private readonly Panel statusPanel = new Panel { Dock = DockStyle.Fill, BackColor = PreviewBackground };
        private readonly System.Windows.Forms.Timer stageTimer = new System.Windows.Forms.Timer { Interval = 120 };
        private readonly CancellationTokenSource lifetime = new CancellationTokenSource();
        private readonly string sessionId = Guid.NewGuid().ToString("N");
        private InteractiveModelResources resources;
        private string modelPath;
        private int request;
        private bool started;
        private bool viewerReady;
        private string pendingStage;
        internal bool Failed { get; private set; }
        private readonly Label statusLabel = new Label
        {
            Dock = DockStyle.Fill,
            Text = "正在初始化 3D 渲染器…",
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 12F),
            BackColor = PreviewBackground,
            ForeColor = Color.White,
        };

        public ModelPreviewControl()
        {
            BackColor = PreviewBackground;
            browserSurface.Region = new Region(Rectangle.Empty);
            browserSurface.Controls.Add(webView);
            statusPanel.Controls.Add(statusLabel);
            Controls.Add(browserSurface);
            Controls.Add(statusPanel);
            statusPanel.BringToFront();
            stageTimer.Tick += (sender, args) =>
            {
                stageTimer.Stop();
                statusLabel.Text = pendingStage;
            };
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
            modelPath = filePath;
            request++;
            if (viewerReady) SendSelection();
            else if (!started) Initialize();
        }

        internal void UnloadModel()
        {
            modelPath = null;
            request++;
            resources?.Clear();
            stageTimer.Stop();
            if (viewerReady && !Failed) SendSelection();
        }

        private void SendSelection()
        {
            var id = request.ToString(CultureInfo.InvariantCulture);
            if (modelPath == null)
            {
                webView.CoreWebView2.PostWebMessageAsJson("{\"type\":\"preview-clear\",\"request\":" + id + "}");
                return;
            }
            var url = resources.Select(request, modelPath);
            webView.CoreWebView2.PostWebMessageAsJson("{\"type\":\"preview-open\",\"request\":" + id + ",\"model\":\"" + url + "\"}");
            PreviewLog.Info($"窗格 {sessionId} 选择 {id}，WebView HWND=0x{webView.Handle.ToInt64():X}：{modelPath}");
        }

        private void SendVisibility()
        {
            if (!viewerReady || Failed || lifetime.IsCancellationRequested) return;
            webView.CoreWebView2?.PostWebMessageAsJson(Visible
                ? "{\"type\":\"preview-visibility\",\"visible\":true}"
                : "{\"type\":\"preview-visibility\",\"visible\":false}");
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            SendVisibility();
        }

        private void Fail(string message)
        {
            Failed = true;
            resources?.Clear();
            ShowError(message);
        }

        private async void Initialize()
        {
            started = true;
            var cancellation = lifetime.Token;
            try
            {
                var host = new WebView2Host(webView);
                var preferences = PreviewSettingsStore.ReadAsync();
                await host.InitializeAsync(cancellation);
                var settings = await preferences;
                cancellation.ThrowIfCancellationRequested();
                resources = new InteractiveModelResources(webView.CoreWebView2);
                PreviewLog.Info($"窗格 {sessionId} 初始化 WebView2，浏览器 PID={webView.CoreWebView2.BrowserProcessId}。");

                webView.CoreWebView2.NavigationCompleted += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested) return;
                    PreviewLog.Info($"NavigationCompleted: success={e.IsSuccess} httpStatus={e.HttpStatusCode}"
                        + (e.IsSuccess ? string.Empty : " webError=" + e.WebErrorStatus));
                    if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                        Fail("无法载入 3D 预览页面：" + e.WebErrorStatus);
                };
                webView.CoreWebView2.ProcessFailed += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested) return;
                    PreviewLog.Info("WebView2 进程异常：" + e.ProcessFailedKind);
                    if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                        e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                        Fail("3D 预览进程已退出，请重新选择文件。");
                };
                webView.CoreWebView2.WebMessageReceived += (s, e) =>
                {
                    if (cancellation.IsCancellationRequested || !host.IsViewerPage(e.Source)) return;
                    var json = e.WebMessageAsJson;
                    var updated = PreviewSettings.FromMessage(json, out var type, out var messageRequest);
                    if (type == "preview-runtime-ready" && !viewerReady)
                    {
                        viewerReady = true;
                        PreviewLog.Info($"窗格 {sessionId} Viewer：{json}");
                        SendVisibility();
                        SendSelection();
                        return;
                    }
                    if (type == "error" && !viewerReady)
                    {
                        Fail("无法初始化 3D 渲染器。");
                        return;
                    }
                    if (Failed || messageRequest != request || modelPath == null) return;
                    if (updated != null) PreviewSettingsStore.Queue(updated);
                    else if (json.Length <= 4096) PreviewLog.Info("Viewer：" + json);
                    switch (type)
                    {
                        case "preview-reading": SetStage("正在读取模型文件…"); break;
                        case "preview-parsing": SetStage("正在解析模型与资源…"); break;
                        case "preview-preparing": SetStage("正在准备 3D 场景…"); break;
                        case "preview-rendering": SetStage("正在渲染首帧…"); break;
                        case "webgl-context-lost":
                            stageTimer.Stop();
                            statusLabel.Text = "3D 渲染暂时中断，正在等待恢复。";
                            break;
                        case "preview-ready":
                        case "error":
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
                Fail("无法启动 3D 预览：" + ex.Message);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !lifetime.IsCancellationRequested)
            {
                lifetime.Cancel();
                PreviewSettingsStore.Flush();
                resources?.Dispose();
                // WebView2.Dispose() closes the underlying controller; ignore any
                // failures during shutdown.
                try { webView.Dispose(); } catch { /* ignore */ }
                stageTimer.Dispose();
                statusPanel.Dispose();
                lifetime.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
