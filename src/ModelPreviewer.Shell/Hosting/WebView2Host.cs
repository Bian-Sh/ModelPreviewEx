using System;
using System.ComponentModel;
using System.Diagnostics;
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
        private const string ProjectHome = "https://github.com/Bian-Sh/ModelPreviewEx";

        private readonly WebView2 webView;
        private readonly bool accelerated;
        private string expectedPage;

        public WebView2Host(WebView2 webView) : this(webView, false) { }

        internal WebView2Host(WebView2 webView, bool accelerated)
        {
            this.webView = webView;
            this.accelerated = accelerated;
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
            cancellation.ThrowIfCancellationRequested();
            // 每个宿主在自己的 STA 创建独立环境，避免跨线程使用以及用户数据目录冲突。
            var profile = new WebView2TemporaryProfile();
            CoreWebView2Environment environment = null;
            bool controllerRequested = false;
            bool initializing = true;
            void OnDisposed(object sender, EventArgs e)
            {
                webView.Disposed -= OnDisposed;
                if (!initializing) profile.RemoveAfterExit(environment);
            }

            webView.Disposed += OnDisposed;
            try
            {
                environment = await CreateEnvironmentAsync(profile.FullName, accelerated);
                cancellation.ThrowIfCancellationRequested();

                var controllerOptions = environment.CreateCoreWebView2ControllerOptions();
                try { controllerOptions.DefaultBackgroundColor = webView.DefaultBackgroundColor; }
                catch (NotImplementedException) { }
                controllerRequested = true;
                await webView.EnsureCoreWebView2Async(environment, controllerOptions);
                cancellation.ThrowIfCancellationRequested();

                // COM 宿主的应用目录指向系统进程，Viewer 资源从本插件 DLL 旁读取。
                var webFolder = System.IO.Path.Combine(
                    System.IO.Path.GetDirectoryName(typeof(WebView2Host).Assembly.Location),
                    "Web");

                webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "viewer.app", webFolder,
                    CoreWebView2HostResourceAccessKind.Deny);
                webView.CoreWebView2.NavigationStarting += (sender, args) => args.Cancel = !IsViewerPage(args.Uri);
                webView.CoreWebView2.FrameNavigationStarting += (sender, args) => args.Cancel = true;
                webView.CoreWebView2.NewWindowRequested += OpenProjectLink;
                webView.CoreWebView2.DownloadStarting += (sender, args) => args.Cancel = true;
                webView.CoreWebView2.PermissionRequested += (sender, args) => args.State = CoreWebView2PermissionState.Deny;
                webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            }
            finally
            {
                initializing = false;
                if (webView.IsDisposed || !controllerRequested || webView.CoreWebView2 == null)
                {
                    webView.Disposed -= OnDisposed;
                    profile.RemoveAfterExit(controllerRequested ? environment : null);
                }
            }
        }

        internal static bool CanOpenProjectLink(string url, bool userInitiated, bool viewerPage) =>
            userInitiated && viewerPage && string.Equals(ProjectHome, url, StringComparison.Ordinal);

        private void OpenProjectLink(object sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            if (!CanOpenProjectLink(args.Uri, args.IsUserInitiated, IsViewerPage(webView.CoreWebView2.Source))) return;
            try
            {
                Process.Start(new ProcessStartInfo(ProjectHome) { UseShellExecute = true })?.Dispose();
            }
            catch (Win32Exception error)
            {
                PreviewLog.Info($"无法在默认浏览器打开项目主页：{error.Message}");
            }
        }

        // 关闭窗口 GPU 合成并不需要关闭 WebGL 的硬件绘制。
        internal static string BrowserArguments(bool accelerated) => accelerated ? "--disable-gpu-compositing" : "--disable-gpu";

        private static System.Threading.Tasks.Task<CoreWebView2Environment> CreateEnvironmentAsync(string userDataFolder, bool accelerated)
        {
            var options = new CoreWebView2EnvironmentOptions { AdditionalBrowserArguments = BrowserArguments(accelerated) };
            return CoreWebView2Environment.CreateAsync(null, userDataFolder, options);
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
            Navigate(ViewerOrigin + "/index.html?mode=interactive&hosted=1" + (accelerated ? "" : "&software=1") + settings.ToQueryString());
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
