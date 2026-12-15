using System;
using System.Windows.Forms;
using SharpShell.SharpPreviewHandler;

namespace ModelPreviewer.Shell.Preview
{
    internal sealed class PreviewPaneSession
    {
        private PreviewPaneSlot owner;
        private ModelPreviewControl viewer;
        private Timer idleTimer;

        public void Attach(PreviewPaneSlot slot, string filePath)
        {
            if (owner == slot) return;
            owner?.Dispose();
            idleTimer?.Stop();
            if (viewer == null || viewer.Failed)
            {
                viewer?.Dispose();
                // 回退仅属于当前渲染宿主；新宿主重新尝试硬件。
                viewer = new ModelPreviewControl { Dock = DockStyle.Fill };
            }
            owner = slot;
            slot.Controls.Add(viewer);
            viewer.LoadModel(filePath);
            viewer.Show();
        }

        public void Detach(PreviewPaneSlot slot)
        {
            if (owner != slot) return;
            owner = null;
            viewer.UnloadModel();
            viewer.Hide();
            slot.Controls.Remove(viewer);
            if (idleTimer == null)
            {
                idleTimer = new Timer { Interval = 5000 };
                idleTimer.Tick += (sender, args) =>
                {
                    idleTimer.Stop();
                    if (owner != null) return;
                    viewer.Dispose();
                    viewer = null;
                    idleTimer.Dispose();
                    idleTimer = null;
                };
            }
            idleTimer.Start();
        }
    }

    internal sealed class PreviewPaneSlot : PreviewHandlerControl
    {
        private readonly PreviewPaneSession session;
        private readonly string filePath;

        public PreviewPaneSlot(PreviewPaneSession session, string filePath)
        {
            this.session = session;
            this.filePath = filePath;
            BackColor = ModelPreviewControl.PreviewBackground;
        }

        protected override void OnHandleCreated(EventArgs args)
        {
            base.OnHandleCreated(args);
            BeginInvoke(new Action(() =>
            {
                if (IsDisposed || Disposing) return;
                try { session.Attach(this, filePath); }
                catch (Exception error)
                {
                    PreviewLog.Error("连接预览窗格", error);
                    var fallback = new ModelPreviewControl { Dock = DockStyle.Fill };
                    fallback.ShowError("无法连接 3D 预览：" + error.Message);
                    Controls.Add(fallback);
                    fallback.BringToFront();
                }
            }));
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) session.Detach(this);
            base.Dispose(disposing);
        }
    }
}
