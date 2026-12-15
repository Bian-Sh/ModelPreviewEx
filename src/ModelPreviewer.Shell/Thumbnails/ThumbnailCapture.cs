using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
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

            var done = new TaskCompletionSource<Bitmap>();
            var cancellation = new CancellationTokenSource(TimeoutMs);

            var thread = new Thread(() =>
            {
                Bitmap result = null;
                try
                {
                    using (var form = new ThumbnailForm(tempPath, size, cancellation.Token))
                    {
                        Application.Run(form);
                        result = form.Result;
                    }
                }
                catch { }
                finally
                {
                    if (!done.TrySetResult(result)) result?.Dispose();
                    cancellation.Dispose();
                    try { File.Delete(tempPath); Directory.Delete(Path.GetDirectoryName(tempPath)); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();

            if (!done.Task.Wait(TimeoutMs)) done.TrySetResult(null);
            return done.Task.Result;
        }

        private static string WriteTempModel(Stream stream, string extension)
        {
            var dir = Path.Combine(Path.GetTempPath(), "ModelPreviewer", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            var path = Path.Combine(dir, "model" + Guid.NewGuid().ToString("N") + extension);
            using (var fs = File.Create(path)) { stream.CopyTo(fs); }
            return path;
        }
    }
}
