using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace ModelPreviewer.Shell.Interop
{
    /// <summary>
    /// Produces a 32bpp bitmap with PREMULTIPLIED alpha bytes. Explorer expects
    /// premultiplied alpha in WTSAT_ARGB thumbnails; GetHbitmap passes the raw
    /// pixel bytes through to the HBITMAP, so the bytes must be premultiplied.
    /// Uses Format32bppArgb (not PArgb) so the premultiplied values are stored
    /// verbatim — GDI+ applies surprising un/premultiply transforms to PArgb.
    /// </summary>
    public static class ArgbBitmap
    {
        public static Bitmap Premultiply(Bitmap source)
        {
            var dst = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb);
            var rect = new Rectangle(0, 0, source.Width, source.Height);

            var srcBits = source.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var dstBits = dst.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);

            try
            {
                int bytes = source.Width * source.Height * 4;
                var srcBuf = new byte[bytes];
                Marshal.Copy(srcBits.Scan0, srcBuf, 0, bytes);

                var dstBuf = new byte[bytes];
                for (int i = 0; i < bytes; i += 4)
                {
                    byte b = srcBuf[i], g = srcBuf[i + 1], r = srcBuf[i + 2], a = srcBuf[i + 3];
                    dstBuf[i]     = (byte)(b * a / 255);
                    dstBuf[i + 1] = (byte)(g * a / 255);
                    dstBuf[i + 2] = (byte)(r * a / 255);
                    dstBuf[i + 3] = a;
                }
                Marshal.Copy(dstBuf, 0, dstBits.Scan0, bytes);
            }
            finally
            {
                source.UnlockBits(srcBits);
                dst.UnlockBits(dstBits);
            }

            return dst;
        }
    }
}
