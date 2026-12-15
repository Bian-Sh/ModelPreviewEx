namespace ModelPreviewer.Shell.Preview
{
    internal sealed class PreviewRenderRecovery
    {
        public PreviewRenderRecovery(bool accelerated) { Accelerated = accelerated; }

        public bool Accelerated { get; private set; }
        public bool? ActualSoftware { get; set; }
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
            Reset(false);
            return true;
        }

        public bool TrySelectSoftware(bool software)
        {
            if ((ActualSoftware ?? !Accelerated) == software) return false;
            Reset(!software);
            return true;
        }

        private void Reset(bool accelerated)
        {
            Accelerated = accelerated;
            ActualSoftware = null;
            RuntimeReady = FirstFramePending = ContextLost = false;
        }
    }
}
