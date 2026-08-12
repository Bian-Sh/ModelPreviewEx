using System.Drawing;
using System.Drawing.Imaging;
using ModelPreviewer.Shell.Interop;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class ArgbBitmapTests
    {
        [Fact]
        public void Premultiply_Returns32bppPArgb_WithPremultipliedPixels()
        {
            var src = new Bitmap(1, 1, PixelFormat.Format32bppArgb);
            try
            {
                src.SetPixel(0, 0, Color.FromArgb(128, 255, 0, 0));
                var dst = ArgbBitmap.Premultiply(src);
                try
                {
                    Assert.Equal(PixelFormat.Format32bppArgb, dst.PixelFormat);
                    var d = dst.GetPixel(0, 0);
                    Assert.Equal(128, d.A);
                    Assert.Equal(128, d.R);
                    Assert.Equal(0, d.G);
                    Assert.Equal(0, d.B);
                }
                finally { dst.Dispose(); }
            }
            finally { src.Dispose(); }
        }

        [Fact]
        public void Premultiply_KeepsOpaquePixels()
        {
            var src = new Bitmap(1, 1, PixelFormat.Format32bppArgb);
            try
            {
                src.SetPixel(0, 0, Color.FromArgb(255, 10, 20, 30));
                var dst = ArgbBitmap.Premultiply(src);
                try
                {
                    var d = dst.GetPixel(0, 0);
                    Assert.Equal(255, d.A);
                    Assert.Equal(10, d.R);
                }
                finally { dst.Dispose(); }
            }
            finally { src.Dispose(); }
        }
    }
}
