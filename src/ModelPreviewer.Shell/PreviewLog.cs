using System;
using System.IO;
using System.Text;

namespace ModelPreviewer.Shell
{
    /// <summary>
    /// Best-effort file logger for the preview handler. Preview handlers run in a
    /// surrogate (prevhost.exe) with no console, and Explorer swallows their
    /// exceptions behind a generic "error in &lt;handler&gt;" message — so we log
    /// to %LOCALAPPDATA%\ModelPreviewer\preview.log for diagnostics.
    /// </summary>
    internal static class PreviewLog
    {
        private static readonly string LogPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "ModelPreviewer", "preview.log");

        public static void Info(string message) => Write("INFO  " + message);

        public static void Error(string context, Exception ex)
        {
            var sb = new StringBuilder();
            for (var e = ex; e != null; e = e.InnerException)
            {
                sb.Append(e.GetType().FullName).Append(": ").Append(e.Message).AppendLine();
                if (!string.IsNullOrEmpty(e.StackTrace)) sb.AppendLine(e.StackTrace);
                sb.Append("---> ");
            }
            Write("ERROR " + context + Environment.NewLine + sb);
        }

        private static void Write(string message)
        {
            try
            {
                var dir = Path.GetDirectoryName(LogPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                {
                    Directory.CreateDirectory(dir);
                }
                File.AppendAllText(LogPath,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine);
            }
            catch
            {
                // Logging must never throw / break the preview.
            }
        }
    }
}
