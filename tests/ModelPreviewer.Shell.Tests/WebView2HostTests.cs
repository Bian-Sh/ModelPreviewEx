using ModelPreviewer.Shell.Hosting;
using System.IO;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class WebView2HostTests
    {
        [Fact]
        public void BuildPreviewUrl_BuildsExpectedUrlForSimplePath()
        {
            var url = WebView2Host.BuildPreviewUrl(@"C:\models\duck.glb");
            Assert.Equal(
                "https://viewer.app/index.html?mode=interactive&model=https%3A%2F%2Fmodel.local%2Fduck.glb",
                url);
        }

        [Fact]
        public void BuildPreviewUrl_AlwaysUsesInteractiveMode()
        {
            var url = WebView2Host.BuildPreviewUrl(@"D:\stuff\a.fbx");
            Assert.Contains("mode=interactive", url);
        }

        [Fact]
        public void BuildPreviewUrl_EncodesSpacesAndNonAscii()
        {
            var url = WebView2Host.BuildPreviewUrl(@"C:\my models\модель.gltf");
            // No raw spaces or non-ascii survive in the query string.
            Assert.DoesNotContain(" ", url);
            Assert.DoesNotContain("модель", url);
            // The model host origin is still present (its letters/dots aren't escaped).
            Assert.Contains("model.local", url);
        }

        [Fact]
        public void BuildPreviewUrl_HandlesFileInRoot()
        {
            var url = WebView2Host.BuildPreviewUrl(@"C:\duck.glb");
            Assert.EndsWith("duck.glb", url);
            Assert.Contains("https%3A%2F%2Fmodel.local%2Fduck.glb", url);
        }

        [Theory]
        [InlineData("https://model.local/parts/t%C3%A9st%231.png", true)]
        [InlineData("https://model.local/parts/model.glb", true)]
        [InlineData("https://remote.example/parts/model.glb", false)]
        [InlineData("https://model.local/parts%5Coutside.png", false)]
        [InlineData("https://model.local/parts/model.glb%3Astream", false)]
        [InlineData("https://model.local/parts../model.glb", false)]
        [InlineData("https://user@model.local/parts/model.glb", false)]
        public void ModelResourcesRemainInMappedFolder(string url, bool allowed)
        {
            Assert.Equal(allowed, ModelResourcePath.IsAllowed(Path.GetTempPath(), url));
        }

        [Theory]
        [InlineData("https://model.local/17/parts/test%231.png", true)]
        [InlineData("https://model.local/16/parts/test.png", false)]
        [InlineData("https://model.local/170/parts/test.png", false)]
        [InlineData("https://model.local/17/../outside.png", false)]
        [InlineData("https://model.local/17/parts%2Foutside.png", false)]
        public void InteractiveResourcesRequireCurrentSelection(string url, bool allowed)
        {
            Assert.Equal(allowed, ModelResourcePath.TryResolve(Path.GetTempPath(), url, "17", out var path));
            if (allowed) Assert.Equal(Path.Combine(Path.GetTempPath(), "parts", "test#1.png"), path);
            else Assert.Null(path);
        }

        [Theory]
        [InlineData("https://github.com/Bian-Sh/ModelPreviewEx", true, true, true)]
        [InlineData("https://github.com/Bian-Sh/ModelPreviewEx", false, true, false)]
        [InlineData("https://github.com/Bian-Sh/ModelPreviewEx", true, false, false)]
        [InlineData("https://github.com/Bian-Sh/ModelPreviewEx/releases", true, true, false)]
        [InlineData("https://github.com.example/Bian-Sh/ModelPreviewEx", true, true, false)]
        [InlineData("file:///C:/example.exe", true, true, false)]
        public void OnlyAnIntentionalProjectLinkFromTheViewerMayOpen(string url, bool userInitiated, bool viewerPage, bool allowed)
        {
            Assert.Equal(allowed, WebView2Host.CanOpenProjectLink(url, userInitiated, viewerPage));
        }
    }
}
