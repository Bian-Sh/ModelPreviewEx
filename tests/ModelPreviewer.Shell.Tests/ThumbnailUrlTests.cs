using ModelPreviewer.Shell.Hosting;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class ThumbnailUrlTests
    {
        [Fact]
        public void BuildThumbnailUrl_BuildsExpectedUrl()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"C:\models\duck.glb", 256);
            Assert.Equal(
                "https://viewer.app/index.html?mode=thumbnail&model=https%3A%2F%2Fmodel.local%2Fduck.glb&size=256",
                url);
        }

        [Fact]
        public void BuildThumbnailUrl_UsesThumbnailMode()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"D:\x\a.fbx", 128);
            Assert.Contains("mode=thumbnail", url);
            Assert.Contains("size=128", url);
        }

        [Fact]
        public void BuildThumbnailUrl_EncodesSpaces()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"C:\my models\cube.obj", 64);
            Assert.DoesNotContain(" ", url);
        }
    }
}
