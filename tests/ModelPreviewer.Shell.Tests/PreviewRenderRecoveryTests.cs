using ModelPreviewer.Shell.Hosting;
using ModelPreviewer.Shell.Preview;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class PreviewRenderRecoveryTests
    {
        [Fact]
        public void AcceleratedWebGlKeepsSoftwareCompositing()
        {
            Assert.Equal("--disable-gpu-compositing", WebView2Host.BrowserArguments(true));
            Assert.Equal("--disable-gpu", WebView2Host.BrowserArguments(false));
        }

        [Fact]
        public void OnlyActiveRenderingPhasesHaveADeadline()
        {
            var recovery = new PreviewRenderRecovery(true);
            Assert.Equal(0, recovery.TimeoutMs(false));
            Assert.True(recovery.TimeoutMs(true) > 0);
            recovery.RuntimeReady = true;
            Assert.Equal(0, recovery.TimeoutMs(true));
            recovery.FirstFramePending = true;
            Assert.True(recovery.TimeoutMs(true) > 0);
            Assert.Equal(0, recovery.TimeoutMs(false));
            recovery.FirstFramePending = false;
            recovery.ContextLost = true;
            Assert.True(recovery.TimeoutMs(true) > 0);
            recovery.ContextLost = false;
            Assert.Equal(0, recovery.TimeoutMs(true));
        }

        [Fact]
        public void FallsBackOnlyOnceAndClearsThePreviousRendererState()
        {
            var recovery = new PreviewRenderRecovery(true) { RuntimeReady = true, FirstFramePending = true, ContextLost = true };
            Assert.True(recovery.TryUseSoftware());
            Assert.False(recovery.Accelerated);
            Assert.False(recovery.RuntimeReady);
            Assert.False(recovery.FirstFramePending);
            Assert.False(recovery.ContextLost);
            Assert.False(recovery.TryUseSoftware());
            Assert.True(recovery.TimeoutMs(true) > 0);
            Assert.False(new PreviewRenderRecovery(false).TryUseSoftware());
        }

        [Fact]
        public void SelectingCurrentBackendKeepsStateButSwitchingResetsIt()
        {
            var recovery = new PreviewRenderRecovery(true) { RuntimeReady = true, FirstFramePending = true, ContextLost = true };
            Assert.False(recovery.TrySelectSoftware(false));
            Assert.True(recovery.RuntimeReady);
            Assert.True(recovery.TrySelectSoftware(true));
            Assert.False(recovery.Accelerated);
            Assert.False(recovery.RuntimeReady);
            Assert.False(recovery.FirstFramePending);
            Assert.False(recovery.ContextLost);
            Assert.False(recovery.TrySelectSoftware(true));
            Assert.True(recovery.TrySelectSoftware(false));
            Assert.True(recovery.Accelerated);
            Assert.True(recovery.TryUseSoftware());
            Assert.False(recovery.TryUseSoftware());
        }

        [Fact]
        public void HardwarePreferenceWithActualSoftwareStillAllowsRetryingHardware()
        {
            var recovery = new PreviewRenderRecovery(true) { RuntimeReady = true, ActualSoftware = true };
            Assert.False(recovery.TrySelectSoftware(true));
            Assert.True(recovery.TrySelectSoftware(false));
            Assert.True(recovery.Accelerated);
            Assert.Null(recovery.ActualSoftware);
        }
    }
}
