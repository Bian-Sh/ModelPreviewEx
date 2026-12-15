using System.IO;
using System.Text;
using ModelPreviewer.Shell.Preview;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class PreviewSettingsTests
    {
        [Theory]
        [InlineData("{", 12)]
        [InlineData("{}", 12)]
        [InlineData("{\"preview\":{}}", 12)]
        [InlineData("{\"preview\":{\"padding\":90}}", 40)]
        [InlineData("{\"preview\":{\"padding\":-3}}", 0)]
        public void ReadsDefaultsAndBounds(string text, int expected)
        {
            using (var stream = new MemoryStream(Encoding.UTF8.GetBytes(text)))
                Assert.Equal(expected, PreviewSettings.Read(stream).Padding);
        }

        [Fact]
        public void SettingsMessageAndDiskDocumentRoundTrip()
        {
            var settings = PreviewSettings.FromMessage("{\"source\":\"model-previewer\",\"type\":\"settings\",\"padding\":27,\"autoRotate\":true}");
            Assert.NotNull(settings);
            using (var stream = new MemoryStream())
            {
                settings.Write(stream);
                stream.Position = 0;
                var restored = PreviewSettings.Read(stream);
                Assert.Equal(27, restored.Padding);
                Assert.True(restored.AutoRotate);
                Assert.Equal("&padding=27&autoRotate=true", restored.ToQueryString());
            }
        }

        [Fact]
        public void OtherMessagesCannotWriteSettings()
        {
            Assert.Null(PreviewSettings.FromMessage("{\"source\":\"untrusted\",\"type\":\"settings\",\"padding\":27,\"autoRotate\":true}"));
            Assert.Null(PreviewSettings.FromMessage("{\"source\":\"model-previewer\",\"type\":\"loaded\",\"padding\":27,\"autoRotate\":true}"));
            Assert.Null(PreviewSettings.FromMessage("{"));
        }

        [Theory]
        [InlineData("model-previewer", "preview-renderer-mode", true)]
        [InlineData("model-previewer", "preview-runtime-ready", false)]
        [InlineData("untrusted", null, null)]
        public void RendererMessagesCarryBackendWithoutModifyingPreferences(string source, string type, bool? software)
        {
            var messageType = type ?? "preview-renderer-mode";
            var value = software == true ? "true" : "false";
            var json = "{\"source\":\"" + source + "\",\"type\":\"" + messageType + "\",\"software\":" + value + ",\"padding\":27,\"autoRotate\":true}";
            Assert.Null(PreviewSettings.FromMessage(json, out var parsedType, out _, out var parsedSoftware));
            Assert.Equal(type, parsedType);
            Assert.Equal(software, parsedSoftware);
        }
    }
}
