namespace ModelPreviewer.Shell.Preview
{
    internal sealed class PreviewRenderRecovery
    {
        public PreviewRenderRecovery(bool accelerated) { Accelerated = accelerated; }

        public bool Accelerated { get; private set; }
        public bool RuntimeReady { get; set; }
        public bool FirstFramePending { get; set; }
        public bool ContextLost { get; set; }

        public int TimeoutMs(bool active)
        {
            if (!active) return 0;
            if (!RuntimeReady) return 10000;
            if (ContextLost) return 4000;
            return FirstFramePending ? 4500 : 0;
        }

        public bool TryUseSoftware()
        {
            if (!Accelerated) return false;
            Accelerated = false;
            RuntimeReady = FirstFramePending = ContextLost = false;
            return true;
        }
    }
}
