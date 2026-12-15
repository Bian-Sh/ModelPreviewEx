using System;
using System.IO;

namespace ModelPreviewer.Shell.Hosting
{
    public static class ModelResourcePath
    {
        public static bool IsAllowed(string root, string requestUri) => TryResolve(root, requestUri, null, out _);

        public static bool TryResolve(string root, string requestUri, string selection, out string filePath)
        {
            filePath = null;
            if (!Uri.TryCreate(requestUri, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps ||
                uri.Host != "model.local" || !uri.IsDefaultPort || uri.UserInfo.Length != 0) return false;

            var prefix = selection == null ? "/" : "/" + selection + "/";
            if (!uri.AbsolutePath.StartsWith(prefix, StringComparison.Ordinal)) return false;
            var segments = uri.AbsolutePath.Substring(prefix.Length).Split('/');
            try
            {
                var path = Path.GetFullPath(root);
                foreach (var encoded in segments)
                {
                    var segment = Uri.UnescapeDataString(encoded);
                    if (segment.Length == 0 || segment.EndsWith(".", StringComparison.Ordinal) ||
                        segment.EndsWith(" ", StringComparison.Ordinal) || segment.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;

                    path = Path.Combine(path, segment);
                    try
                    {
                        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) return false;
                    }
                    catch (FileNotFoundException) { }
                    catch (DirectoryNotFoundException) { }
                }
                filePath = path;
                return true;
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException ||
                ex is ArgumentException || ex is NotSupportedException) { return false; }
        }
    }
}
