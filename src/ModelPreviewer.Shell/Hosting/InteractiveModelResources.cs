using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace ModelPreviewer.Shell.Hosting
{
    internal sealed class InteractiveModelResources : IDisposable
    {
        private const string Cors = "Access-Control-Allow-Origin: https://viewer.app\r\nCache-Control: no-store\r\n";
        private readonly CoreWebView2 browser;
        private Selection active;
        private bool disposed;

        private sealed class Selection
        {
            public string Root;
            public string Key;
            public readonly List<FileStream> Streams = new List<FileStream>();
        }

        public InteractiveModelResources(CoreWebView2 browser)
        {
            this.browser = browser;
            browser.AddWebResourceRequestedFilter(WebView2Host.ModelOrigin + "/*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            browser.WebResourceRequested += Serve;
        }

        public string Select(int id, string filePath)
        {
            Clear();
            active = new Selection { Root = Path.GetDirectoryName(filePath), Key = id.ToString(CultureInfo.InvariantCulture) };
            return WebView2Host.ModelOrigin + "/" + active.Key + "/" + Uri.EscapeDataString(Path.GetFileName(filePath));
        }

        public void Clear()
        {
            var previous = active;
            active = null;
            if (previous != null) foreach (var stream in previous.Streams) stream.Dispose();
        }

        private async void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs args)
        {
            var selection = active;
            var url = args.Request.Uri;
            var method = args.Request.Method;
            var deferral = args.GetDeferral();
            FileStream stream = null;
            try
            {
                if (selection != null && method == "GET")
                {
                    stream = await Task.Run(() => ModelResourcePath.TryResolve(selection.Root, url, selection.Key, out var path)
                        ? Open(path) : null);
                }

                if (disposed) return;
                if (selection != active || stream == null)
                {
                    args.Response = browser.Environment.CreateWebResourceResponse(null, 404, "Not Found", Cors);
                    return;
                }

                var headers = Cors + "Content-Type: " + ContentType(stream.Name) + "\r\nContent-Length: " +
                    stream.Length.ToString(CultureInfo.InvariantCulture) + "\r\n";
                args.Response = browser.Environment.CreateWebResourceResponse(stream, 200, "OK", headers);
                selection.Streams.Add(stream);
                stream = null;
            }
            catch (InvalidOperationException) when (disposed) { }
            catch (Exception error)
            {
                PreviewLog.Error("读取预览模型资源", error);
                if (!disposed) args.Response = browser.Environment.CreateWebResourceResponse(null, 500, "Read Error", Cors);
            }
            finally
            {
                stream?.Dispose();
                try { deferral.Dispose(); } catch (InvalidOperationException) when (disposed) { }
            }
        }

        private static FileStream Open(string path)
        {
            try { return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete); }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        private static string ContentType(string path)
        {
            switch (Path.GetExtension(path).ToLowerInvariant())
            {
                case ".png": return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".bmp": return "image/bmp";
                case ".webp": return "image/webp";
                case ".gltf": return "model/gltf+json";
                default: return "application/octet-stream";
            }
        }

        public void Dispose()
        {
            disposed = true;
            Clear();
            browser.WebResourceRequested -= Serve;
        }
    }
}
