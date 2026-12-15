using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using ModelPreviewer.Shell.Hosting;
using ModelPreviewer.Shell.Interop;
using Microsoft.Web.WebView2.WinForms;

namespace ModelPreviewer.Shell.Thumbnails
{
    /// <summary>
    /// Offscreen form that hosts a WebView2, renders the model in thumbnail mode,
    /// and captures a transparent PNG. Created and Run on a dedicated STA thread
    /// by ThumbnailCapture. Positioned offscreen but Visible so WebView2 composites
    /// (a hidden window can fail to render in the surrogate).
    /// </summary>
    internal class ThumbnailForm : Form
    {
        private readonly WebView2 webView = new WebView2 { Dock = DockStyle.Fill };
        private readonly string modelPath;
        private readonly int size;
        private readonly CancellationToken cancellation;

        public Bitmap Result { get; private set; }

        public ThumbnailForm(string modelPath, int size, CancellationToken cancellation)
        {
            this.modelPath = modelPath;
            this.size = size;
            this.cancellation = cancellation;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000); // offscreen, but a real visible window
            ClientSize = new Size(size, size);
            Text = "ModelPreviewer Thumbnail";
            Controls.Add(webView);
        }

        protected override bool ShowWithoutActivation => true;

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                return cp;
            }
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                var host = new WebView2Host(webView);
                webView.DefaultBackgroundColor = Color.Transparent; // before init
                await host.InitializeAsync(cancellation);
                host.RegisterModelFolder(Path.GetDirectoryName(modelPath) ?? string.Empty);
                host.NavigateThumbnail(modelPath, size);

                // Poll the viewer status until the model is loaded (or the deadline).
                var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(4);
                bool loaded = false;
                while (DateTime.UtcNow < deadline)
                {
                    await Task.Delay(100, cancellation);
                    var s = await webView.CoreWebView2.ExecuteScriptAsync("window.__viewerStatus");
                    if (s != null && s.StartsWith("\"loaded|", StringComparison.Ordinal)) { loaded = true; break; }
                    if (s != null && s.StartsWith("\"error|", StringComparison.Ordinal)) return;
                }
                if (!loaded) { Result = null; return; }

                await Task.Delay(60, cancellation);

                using (var ms = new MemoryStream())
                {
                    await host.CapturePngAsync(ms);
                    ms.Position = 0;
                    using (var raw = new Bitmap(ms))
                    {
                        Result = ArgbBitmap.Premultiply(raw);
                    }
                }
            }
            catch
            {
                Result = null;
            }
            finally
            {
                Close(); // ends Application.Run on the worker thread
            }
        }
    }
}
