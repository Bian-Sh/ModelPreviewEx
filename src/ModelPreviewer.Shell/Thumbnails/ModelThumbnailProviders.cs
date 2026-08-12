using System.Drawing;
using System.Runtime.InteropServices;
using SharpShell.Attributes;
using SharpShell.SharpThumbnailHandler;

namespace ModelPreviewer.Shell.Thumbnails
{
    /// <summary>
    /// Shared base for the per-extension thumbnail providers. SharpThumbnailHandler
    /// is stream-based (no file path/extension), so each subclass hardcodes its
    /// extension for temp-file naming + viewer loader selection.
    /// </summary>
    public abstract class ModelThumbnailProviderBase : SharpThumbnailHandler
    {
        protected abstract string FileExtension { get; }

        protected override Bitmap GetThumbnailImage(uint width)
            => ThumbnailCapture.Capture(SelectedItemStream, FileExtension, (int)width);
    }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A01")]
    [DisplayName("3D Model Thumbnail (GLB)")]
    [COMServerAssociation(AssociationType.FileExtension, ".glb")]
    public class GlbModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".glb"; }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A02")]
    [DisplayName("3D Model Thumbnail (glTF)")]
    [COMServerAssociation(AssociationType.FileExtension, ".gltf")]
    public class GltfModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".gltf"; }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A03")]
    [DisplayName("3D Model Thumbnail (OBJ)")]
    [COMServerAssociation(AssociationType.FileExtension, ".obj")]
    public class ObjModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".obj"; }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A04")]
    [DisplayName("3D Model Thumbnail (STL)")]
    [COMServerAssociation(AssociationType.FileExtension, ".stl")]
    public class StlModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".stl"; }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A05")]
    [DisplayName("3D Model Thumbnail (FBX)")]
    [COMServerAssociation(AssociationType.FileExtension, ".fbx")]
    public class FbxModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".fbx"; }

    [ComVisible(true)]
    [Guid("C1A0F131-2B3D-4A5E-8F6A-9C0D1E2F3A06")]
    [DisplayName("3D Model Thumbnail (3DS)")]
    [COMServerAssociation(AssociationType.FileExtension, ".3ds")]
    public class ThreeDsModelThumbnailProvider : ModelThumbnailProviderBase
    { protected override string FileExtension => ".3ds"; }
}
