using System;
using System.Collections.Generic;
using ModelPreviewer.Installer;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class InstallerPreviewHostsTests
    {
        private const string SystemPreviewHost = @"C:\Windows\System32\prevhost.exe";
        private const string MatchingCommand = @"""C:\Windows\System32\prevhost.exe"" {8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B} -Embedding";
        private static readonly DateTime Started = new DateTime(2026, 12, 16, 1, 0, 0, DateTimeKind.Utc);

        [Fact]
        public void IdentifiesOnlyTheNativeSystemSurrogateWithTheExactPreviewClsid()
        {
            Assert.True(PreviewHosts.IsDedicated(SystemPreviewHost, MatchingCommand, SystemPreviewHost));
            Assert.True(PreviewHosts.IsDedicated(SystemPreviewHost, MatchingCommand.ToLowerInvariant(), SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(@"C:\Users\demo\prevhost.exe", MatchingCommand, SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(@"C:\Windows\SysWOW64\prevhost.exe", MatchingCommand, SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(SystemPreviewHost, MatchingCommand.Replace("A2B}", "A2C}"), SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(SystemPreviewHost, MatchingCommand + " trailing", SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(SystemPreviewHost, MatchingCommand.Replace("-Embedding", "-Manual"), SystemPreviewHost));
            Assert.False(PreviewHosts.IsDedicated(SystemPreviewHost, null, SystemPreviewHost));
        }

        [Fact]
        public void AReusedPidOrDifferentSessionDoesNotIdentifyTheSameProcess()
        {
            Assert.True(PreviewHosts.SameInstance(Started, Started.AddTicks(9), 1, 1));
            Assert.False(PreviewHosts.SameInstance(Started, Started.AddTicks(10), 1, 1));
            Assert.False(PreviewHosts.SameInstance(Started, Started.AddSeconds(1), 1, 1));
            Assert.False(PreviewHosts.SameInstance(Started, Started, 1, 2));
        }

        [Fact]
        public void CapturedHostsAreRecheckedAndAReplacementIsAlsoClosed()
        {
            var closed = new List<int>();
            var first = new PreviewHost(456, Started);
            var second = new PreviewHost(789, Started.AddSeconds(1));
            var snapshots = new Queue<IReadOnlyList<PreviewHost>>(new IReadOnlyList<PreviewHost>[]
            {
                Array.Empty<PreviewHost>(), new[] { second }, Array.Empty<PreviewHost>(), Array.Empty<PreviewHost>(),
            });

            PreviewHosts.CloseBeforeInstall(new[] { first }, snapshots.Dequeue,
                (process, _) => closed.Add(process.Pid), TimeSpan.FromSeconds(2));

            Assert.Equal(new[] { 456, 789 }, closed);
            Assert.Empty(snapshots);
        }

        [Fact]
        public void FailedTerminationDoesNotProceedToAnotherProbe()
        {
            var probes = 0;
            var error = Assert.Throws<InvalidOperationException>(() => PreviewHosts.CloseBeforeInstall(
                new[] { new PreviewHost(456, Started) },
                () => { probes++; return Array.Empty<PreviewHost>(); },
                (process, _) => throw new InvalidOperationException($"PID {process.Pid} 拒绝访问。"), TimeSpan.FromSeconds(1)));

            Assert.Contains("456", error.Message);
            Assert.Equal(0, probes);
        }

        [Fact]
        public void AProcessThatKeepsReappearingDoesNotProduceASuccessResult()
        {
            var first = new PreviewHost(456, Started);
            var attempts = 0;
            var error = Assert.Throws<TimeoutException>(() => PreviewHosts.CloseBeforeInstall(new[] { first },
                () => new[] { new PreviewHost(456 + attempts, Started.AddSeconds(attempts)) },
                (_, __) => attempts++, TimeSpan.FromMilliseconds(80)));

            Assert.Matches("45[67]", error.Message);
            Assert.InRange(attempts, 1, 2);
        }
    }
}
