using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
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
        private readonly WebView2 webView = new WebView2 { Dock = DockStyle.Fill };
        private readonly Label statusLabel = new Label
        {
            Dock = DockStyle.Fill,
            Text = "Загрузка модели…",
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 12F),
            BackColor = Color.FromArgb(28, 28, 28),
            ForeColor = Color.White,
        };

        public ModelPreviewControl()
        {
            BackColor = Color.FromArgb(28, 28, 28);
            // webView first (bottom), statusLabel added last (on top until hidden).
            Controls.Add(webView);
            Controls.Add(statusLabel);
        }

        /// <summary>Shows a message in the status label (used for errors).</summary>
        public void ShowError(string message)
        {
            statusLabel.Text = message;
            statusLabel.Visible = true;
        }

        /// <summary>
        /// Initializes WebView2, maps the model folder, and navigates to the
        /// viewer. Fire-and-forget from DoPreview; updates statusLabel on outcome.
        /// </summary>
        public async void LoadModel(string filePath)
        {
            PreviewLog.Info("LoadModel start: " + filePath);
            try
            {
                var host = new Hosting.WebView2Host(webView);
                PreviewLog.Info("InitializeAsync…");
                await host.InitializeAsync();
                PreviewLog.Info("InitializeAsync done.");

                // Capture JS-side diagnostics: navigation result and messages
                // posted by the viewer (model size / camera distance / load errors).
                webView.CoreWebView2.NavigationCompleted += async (s, e) =>
                {
                    PreviewLog.Info($"NavigationCompleted: success={e.IsSuccess} httpStatus={e.HttpStatusCode}"
                        + (e.IsSuccess ? string.Empty : " webError=" + e.WebErrorStatus));
                    if (!e.IsSuccess) return;
                    try
                    {
                        // Read viewer status via ExecuteScriptAsync (the postMessage
                        // channel turned out unreliable). Probe now and again after
                        // the model has had time to load.
                        var p1 = await webView.CoreWebView2.ExecuteScriptAsync(
                            "JSON.stringify({boot:window.__pageBoot, status:window.__viewerStatus, pageError:window.__pageError})");
                        PreviewLog.Info("JS probe @nav: " + p1);
                        await System.Threading.Tasks.Task.Delay(3000);
                        var p2 = await webView.CoreWebView2.ExecuteScriptAsync(
                            "JSON.stringify({status:window.__viewerStatus, frames:window.__frames, hidden:document.hidden, visState:document.visibilityState, cw:(document.getElementById('canvas')||{}).width, ch:(document.getElementById('canvas')||{}).height, cssW:(document.getElementById('canvas')||{}).clientWidth, cssH:(document.getElementById('canvas')||{}).clientHeight, pageError:window.__pageError, errText:(document.getElementById('error')||{}).textContent})");
                        PreviewLog.Info("JS probe @+3s: " + p2);
                    }
                    catch (Exception pex) { PreviewLog.Error("JS probe", pex); }
                };
                webView.CoreWebView2.WebMessageReceived += (s, e) =>
                    PreviewLog.Info("JS message: " + e.TryGetWebMessageAsString());

                host.RegisterModelFolder(Path.GetDirectoryName(filePath) ?? string.Empty);
                PreviewLog.Info("Model folder registered.");

                statusLabel.Visible = false;
                host.NavigatePreview(filePath);
                PreviewLog.Info("Navigated to preview URL.");
            }
            catch (WebView2RuntimeNotFoundException ex)
            {
                PreviewLog.Error("LoadModel (no WebView2 runtime)", ex);
                statusLabel.Text = "Не найден WebView2 Runtime. Установите его с aka.ms/webview2.";
                statusLabel.Visible = true;
            }
            catch (Exception ex)
            {
                PreviewLog.Error("LoadModel", ex);
                statusLabel.Text = "Ошибка предпросмотра: " + ex.Message;
                statusLabel.Visible = true;
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                // WebView2.Dispose() closes the underlying controller; ignore any
                // failures during shutdown.
                try { webView.Dispose(); } catch { /* ignore */ }
                statusLabel.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
