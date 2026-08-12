using System;
using System.Drawing;
using System.IO;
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

        public Bitmap Result { get; private set; }

        public ThumbnailForm(string modelPath, int size)
        {
            this.modelPath = modelPath;
            this.size = size;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000); // offscreen, but a real visible window
            ClientSize = new Size(size, size);
            Text = "ModelPreviewer Thumbnail";
            Controls.Add(webView);
        }

        // WS_EX_NOACTIVATE + never shown: the form runs its WebView2 message pump
        // but is never shown as a foreground window, so generating a thumbnail
        // doesn't steal focus from Explorer (which made Explorer's window appear
        // to minimize/flicker on file selection).
        private bool _allowVisible = false;

        protected override void SetVisibleCore(bool value)
        {
            if (!_allowVisible) value = false;       // never show the form
            if (!IsHandleCreated) CreateControl();    // but force the HWND so WebView2 can attach
            base.SetVisibleCore(value);
        }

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
                await host.InitializeAsync();
                host.RegisterModelFolder(Path.GetDirectoryName(modelPath) ?? string.Empty);
                host.NavigateThumbnail(modelPath, size);

                // Poll the viewer status until the model is loaded (or the deadline).
                var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(4);
                bool loaded = false;
                while (DateTime.UtcNow < deadline)
                {
                    await Task.Delay(100);
                    var s = await webView.CoreWebView2.ExecuteScriptAsync("window.__viewerStatus");
                    if (s != null && s.Contains("loaded")) { loaded = true; break; }
                }
                if (!loaded) { Result = null; return; }

                await Task.Delay(60); // let the single thumbnail frame paint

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
