using System;
using System.Runtime.InteropServices;
using SharpShell.Attributes;
using SharpShell.SharpPreviewHandler;

namespace ModelPreviewer.Shell.Preview
{
    /// <summary>
    /// Shell preview handler for 3D model files. SharpShell implements
    /// IPreviewHandler / IInitializeWithFile plumbing; we only override DoPreview
    /// to create and configure the preview control.
    /// </summary>
    [ComVisible(true)]
    [Guid("8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B")]
    // WebView2 needs to spawn its browser process and write to a user-data
    // folder; that fails under the low-integrity surrogate that preview handlers
    // run in by default, so disable low-IL isolation (standard for web-based
    // preview handlers).
    [PreviewHandler(DisableLowILProcessIsolation = true)]
    [DisplayName("3D Model Preview")]
#pragma warning disable CS0618 // FileExtension is deprecated but is the reliable way to attach a preview handler directly to these (often classless) extensions.
    [COMServerAssociation(AssociationType.FileExtension,
        ".obj", ".stl", ".gltf", ".glb", ".fbx", ".3ds")]
#pragma warning restore CS0618
    public class ModelPreviewHandler : SharpPreviewHandler
    {
        private readonly PreviewPaneSession session = new PreviewPaneSession();

        protected override PreviewHandlerControl DoPreview()
        {
            PreviewLog.Info("DoPreview start: " + SelectedFilePath);
            try
            {
                return new PreviewPaneSlot(session, SelectedFilePath);
            }
            catch (Exception ex)
            {
                // If construction fails, show the error in-pane instead of letting
                // Explorer render its generic "error in handler" message.
                PreviewLog.Error("DoPreview", ex);
                var err = new ModelPreviewControl();
                err.ShowError("无法初始化 3D 预览：" + ex.Message);
                return err;
            }
        }
    }
}
