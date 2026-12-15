using System;
using System.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using ModelPreviewer.Shell.Preview;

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
        private string expectedPage;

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
        public async System.Threading.Tasks.Task InitializeAsync(CancellationToken cancellation = default)
        {
            // Create the environment fresh on THIS thread and use it on THIS
            // thread. WebView2 environments are thread-affined (must be used on
            // the thread that created them) AND only one may exist per
            // user-data-folder per process (ERROR_BUSY otherwise). A unique
            // folder per use sidesteps both: each thread gets its own env on its
            // own folder, so no cross-thread access and no folder contention.
            var environment = await CreateEnvironmentAsync();
            cancellation.ThrowIfCancellationRequested();

            var controllerOptions = environment.CreateCoreWebView2ControllerOptions();
            try { controllerOptions.DefaultBackgroundColor = webView.DefaultBackgroundColor; }
            catch (NotImplementedException) { }
            await webView.EnsureCoreWebView2Async(environment, controllerOptions);
            cancellation.ThrowIfCancellationRequested();

            // Web/ is copied next to the DLL at build time. Use the assembly
            // location (NOT AppDomain.BaseDirectory, which is the prevhost.exe
            // system folder inside the COM surrogate).
            var webFolder = System.IO.Path.Combine(
                System.IO.Path.GetDirectoryName(typeof(WebView2Host).Assembly.Location),
                "Web");

            webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "viewer.app", webFolder,
                CoreWebView2HostResourceAccessKind.Deny);
            webView.CoreWebView2.NavigationStarting += (sender, args) => args.Cancel = !IsViewerPage(args.Uri);
            webView.CoreWebView2.FrameNavigationStarting += (sender, args) => args.Cancel = true;
            webView.CoreWebView2.NewWindowRequested += (sender, args) => args.Handled = true;
            webView.CoreWebView2.DownloadStarting += (sender, args) => args.Cancel = true;
            webView.CoreWebView2.PermissionRequested += (sender, args) => args.State = CoreWebView2PermissionState.Deny;
            webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
        }

        // One environment PER USE, created on the using thread, with a UNIQUE
        // user-data folder (under temp, so the OS reclaims it). See InitializeAsync.
        private static System.Threading.Tasks.Task<Microsoft.Web.WebView2.Core.CoreWebView2Environment> CreateEnvironmentAsync()
        {
            var userDataFolder = System.IO.Path.Combine(
                System.IO.Path.GetTempPath(),
                "ModelPreviewer_wv2_" + System.Guid.NewGuid().ToString("N"));
            System.IO.Directory.CreateDirectory(userDataFolder);
            // --disable-gpu: in the Explorer surrogates, GPU compositing fails
            // (page renders internally but shows a white surface and rAF is
            // starved). Software compositing fixes both.
            var options = new Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions
            {
                AdditionalBrowserArguments = "--disable-gpu"
            };
            return Microsoft.Web.WebView2.Core.CoreWebView2Environment
                .CreateAsync(null, userDataFolder, options);
        }

        /// <summary>
        /// Maps the model's parent folder to the model.local virtual host, so the
        /// viewer can load the model file and any sibling textures/.bin/.mtl.
        /// </summary>
        public void RegisterModelFolder(string modelFolder)
        {
            var core = webView.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping("model.local", modelFolder, CoreWebView2HostResourceAccessKind.Allow);
            core.AddWebResourceRequestedFilter(ModelOrigin + "/*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (sender, args) =>
            {
                if (!ModelResourcePath.IsAllowed(modelFolder, args.Request.Uri))
                    args.Response = core.Environment.CreateWebResourceResponse(null, 403, "Forbidden", "");
            };
        }

        /// <summary>
        /// Navigates the viewer to the preview URL for the given model file.
        /// </summary>
        public void NavigatePreview(string filePath, PreviewSettings settings)
        {
            Navigate(BuildPreviewUrl(filePath) + settings.ToQueryString());
        }

        internal void NavigateSession(PreviewSettings settings)
        {
            Navigate(ViewerOrigin + "/index.html?mode=interactive&hosted=1" + settings.ToQueryString());
        }

        public bool IsViewerPage(string source) => string.Equals(expectedPage, source, StringComparison.Ordinal);

        private void Navigate(string url)
        {
            expectedPage = new Uri(url).AbsoluteUri;
            webView.CoreWebView2.Navigate(expectedPage);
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
            Navigate(BuildThumbnailUrl(filePath, size));
        }

        /// <summary>Captures the current WebView2 frame as a PNG into the target stream.</summary>
        public async System.Threading.Tasks.Task CapturePngAsync(System.IO.Stream target)
        {
            await webView.CoreWebView2.CapturePreviewAsync(
                Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png, target);
        }
    }
}
