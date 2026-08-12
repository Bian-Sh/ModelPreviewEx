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
            // WebView2 needs a writable user-data folder; prevhost.exe's default
            // location may not be writable, so use a per-app folder in LOCALAPPDATA.
            webView.CreationProperties = new CoreWebView2CreationProperties
            {
                UserDataFolder = System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ModelPreviewer", "EBWebView"),
            };

            await webView.EnsureCoreWebView2Async();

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
    }
}
