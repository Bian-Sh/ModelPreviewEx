using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace ModelPreviewer.Shell.Thumbnails
{
    /// <summary>
    /// Runs the offscreen WebView2 thumbnail capture on a dedicated STA thread
    /// (WebView2 needs a message pump). Blocks the caller up to ~5 s.
    /// </summary>
    internal static class ThumbnailCapture
    {
        private const int TimeoutMs = 5000;

        /// <summary>
        /// Captures a thumbnail for the given model content stream. Returns null on
        /// any failure or timeout (caller -> Explorer shows the default type icon).
        /// </summary>
        public static Bitmap Capture(Stream modelStream, string extension, int size)
        {
            if (modelStream == null || size <= 0) return null;

            string tempPath;
            try
            {
                tempPath = WriteTempModel(modelStream, extension);
            }
            catch { return null; }

            Bitmap result = null;
            var done = new ManualResetEvent(false);

            var thread = new Thread(() =>
            {
                try
                {
                    var form = new ThumbnailForm(tempPath, size);
                    form.FormClosed += (s, e) => done.Set();
                    Application.Run(form);
                    result = form.Result;
                }
                catch { result = null; }
                finally { done.Set(); }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();

            bool ok = done.WaitOne(TimeoutMs);
            if (!ok)
            {
                // Timed out: best-effort; the background thread finishes on its own.
                return null;
            }
            return result;
        }

        private static string WriteTempModel(Stream stream, string extension)
        {
            var dir = Path.Combine(Path.GetTempPath(), "ModelPreviewer");
            Directory.CreateDirectory(dir);
            var path = Path.Combine(dir, "model" + Guid.NewGuid().ToString("N") + extension);
            using (var fs = File.Create(path)) { stream.CopyTo(fs); }
            return path;
        }
    }
}
