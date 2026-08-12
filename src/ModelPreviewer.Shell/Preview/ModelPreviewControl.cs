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

        /// <summary>
        /// Initializes WebView2, maps the model folder, and navigates to the
        /// viewer. Fire-and-forget from DoPreview; updates statusLabel on outcome.
        /// </summary>
        public async void LoadModel(string filePath)
        {
            try
            {
                var host = new Hosting.WebView2Host(webView);
                await host.InitializeAsync();
                host.RegisterModelFolder(Path.GetDirectoryName(filePath) ?? string.Empty);
                statusLabel.Visible = false;
                host.NavigatePreview(filePath);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                statusLabel.Text = "Не найден WebView2 Runtime. Установите его с aka.ms/webview2.";
                statusLabel.Visible = true;
            }
            catch (Exception ex)
            {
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
