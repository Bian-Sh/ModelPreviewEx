using System;
using Microsoft.Web.WebView2.WinForms;

namespace ModelPreviewer.Shell.Hosting
{
    /// <summary>
    /// Owns the WebView2 lifecycle for the preview handler: async init, virtual
    /// host mapping, navigation. Also exposes the pure URL builder used to point
    /// the Phase 1 viewer at the selected model file.
    /// </summary>
    public sealed class WebView2Host
    {
        // The Phase 1 viewer bundle is served from this virtual host.
        public const string ViewerOrigin = "https://viewer.app";
        // The selected model's parent folder is served from this virtual host.
        public const string ModelOrigin = "https://model.local";

        private readonly WebView2 webView;

        public WebView2Host(WebView2 webView)
        {
            this.webView = webView;
        }

        /// <summary>
        /// Builds the viewer URL for a model file path. Pure function (unit-tested).
        /// </summary>
        public static string BuildPreviewUrl(string filePath)
        {
            var fileName = System.IO.Path.GetFileName(filePath);
            var modelUrl = ModelOrigin + "/" + Uri.EscapeDataString(fileName);
            return ViewerOrigin + "/index.html?mode=interactive&model="
                + Uri.EscapeDataString(modelUrl);
        }

        /// <summary>
        /// Creates the WebView2 environment and registers the viewer-app virtual
        /// host (mapped to the Web/ bundle next to the DLL). Must be awaited
        /// before navigation.
        /// </summary>
        public async System.Threading.Tasks.Task InitializeAsync()
        {
            // WebView2 allows only ONE environment per user-data-folder per
            // process. A preview handler is instantiated many times inside one
            // prevhost.exe; if each instance created its own environment on the
            // same folder, the second would fail with ERROR_BUSY (0x800700AA).
            // So we create the environment once per process and reuse it.
            var environment = await GetEnvironmentAsync();

            await webView.EnsureCoreWebView2Async(environment);

            // Web/ is copied next to the DLL at build time. Use the assembly
            // location (NOT AppDomain.BaseDirectory, which is the prevhost.exe
            // system folder inside the COM surrogate).
            var webFolder = System.IO.Path.Combine(
                System.IO.Path.GetDirectoryName(typeof(WebView2Host).Assembly.Location),
                "Web");

            webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "viewer.app", webFolder,
                Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
        }

        // Process-wide shared WebView2 environment (one browser process for all
        // preview-handler instances in this prevhost.exe).
        private static System.Threading.Tasks.Task<Microsoft.Web.WebView2.Core.CoreWebView2Environment> s_environmentTask;
        private static readonly object s_environmentLock = new object();

        private static System.Threading.Tasks.Task<Microsoft.Web.WebView2.Core.CoreWebView2Environment> GetEnvironmentAsync()
        {
            lock (s_environmentLock)
            {
                if (s_environmentTask == null)
                {
                    var userDataFolder = System.IO.Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                        "ModelPreviewer", "EBWebView");
                    // --disable-gpu: in the Explorer preview-pane surrogate, GPU
                    // compositing fails (page renders internally but shows a white
                    // surface and requestAnimationFrame is starved). Software
                    // compositing fixes both.
                    var options = new Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions
                    {
                        AdditionalBrowserArguments = "--disable-gpu"
                    };
                    s_environmentTask = Microsoft.Web.WebView2.Core.CoreWebView2Environment
                        .CreateAsync(null, userDataFolder, options);
                }
                return s_environmentTask;
            }
        }

        /// <summary>
        /// Maps the model's parent folder to the model.local virtual host, so the
        /// viewer can load the model file and any sibling textures/.bin/.mtl.
        /// </summary>
        public void RegisterModelFolder(string modelFolder)
        {
            webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "model.local", modelFolder,
                Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind.Allow);
        }

        /// <summary>
        /// Navigates the viewer to the preview URL for the given model file.
        /// </summary>
        public void NavigatePreview(string filePath)
        {
            webView.CoreWebView2.Navigate(BuildPreviewUrl(filePath));
        }

        /// <summary>Builds the viewer thumbnail URL for a model file + size. Pure.</summary>
        public static string BuildThumbnailUrl(string filePath, int size)
        {
            var fileName = System.IO.Path.GetFileName(filePath);
            var modelUrl = ModelOrigin + "/" + Uri.EscapeDataString(fileName);
            return ViewerOrigin + "/index.html?mode=thumbnail&model="
                + Uri.EscapeDataString(modelUrl) + "&size=" + size;
        }

        /// <summary>Navigates the viewer to the thumbnail URL for the given model + size.</summary>
        public void NavigateThumbnail(string filePath, int size)
        {
            webView.CoreWebView2.Navigate(BuildThumbnailUrl(filePath, size));
        }

        /// <summary>Captures the current WebView2 frame as a PNG into the target stream.</summary>
        public async System.Threading.Tasks.Task CapturePngAsync(System.IO.Stream target)
        {
            await webView.CoreWebView2.CapturePreviewAsync(
                Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png, target);
        }
    }
}
