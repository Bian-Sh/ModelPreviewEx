# 3D Model Thumbnails — Phase 2b Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render 3D-model thumbnails (transparent background) into Explorer's file list via `IThumbnailProvider`, by offscreen-rendering the Phase 1 viewer and capturing a frame.

**Architecture:** A `SharpThumbnailHandler` subclass receives the model file as a stream (SharpShell), saves it to a temp file, and on a dedicated STA worker thread (with a WinForms message pump) runs an offscreen WebView2 in the viewer's thumbnail mode. After polling `window.__viewerStatus === 'loaded'`, it `CapturePreview`s a PNG, decodes + premultiplies to a 32bpp PARGB bitmap, and returns it. SharpShell converts that to the HBITMAP. A 5 s timeout returns null (Explorer shows the default type icon).

**Tech Stack:** .NET Framework 4.8 + WinForms, SharpShell 2.7.2 (`SharpThumbnailHandler`), Microsoft.Web.WebView2 1.0.4129.50, the Phase 1 viewer (thumbnail mode). xUnit for pure logic.

**Spec:** `docs/superpowers/specs/2026-08-12-3d-thumbnails-phase2b-design.md`

---

## Spec deviation (registered during planning)

The spec assumed the thumbnail provider gets the file **path** (to map `model.local` to the file's folder, loading sibling textures, and to know the format). In reality `SharpThumbnailHandler` is **stream-based** (`InitializeWithStreamServer`) — it exposes `SelectedItemStream` (content) but **no path and no file extension**, and `SelectedFilePath` does not exist on this base. The viewer picks its Three.js loader by the model URL's extension, so the provider must know the format.

**Resolution:** six thin subclasses of `SharpThumbnailHandler`, one per extension (`.glb`, `.gltf`, `.obj`, `.stl`, `.fbx`, `.3ds`), each hardcoding its extension. Each writes the stream to a temp file named `model.<ext>` and maps `model.local` to the temp dir. No byte-sniffing, no ambiguity. **Consequence:** self-contained models (`.glb`, `.obj`, `.stl`, `.fbx`, `.3ds`) thumbnail fully; `.gltf` with **external** resources (separate `.bin`/`.png`) shows geometry only (no textures) in the thumbnail. Acceptable for v1; documented.

**Alpha approach:** return a premultiplied `Format32bppPargb` bitmap; SharpShell's base does `GetHbitmap` + `WTSAT_ARGB`. This reliably preserves transparency on Windows 10/11 in practice. **Fallback** (if manual testing shows a black/opaque background): switch HBITMAP creation to a 32bpp premultiplied DIB section by re-implementing `IThumbnailProvider.GetThumbnail` (noted at the end of this plan).

---

## File structure

```
src/ModelPreviewer.Shell/
├── Thumbnails/
│   ├── ModelThumbnailProviders.cs    # base + 6 per-extension SharpThumbnailHandler subclasses
│   ├── ThumbnailCapture.cs           # worker STA thread + timeout → Bitmap|null
│   └── ThumbnailForm.cs              # offscreen WebView2 form: init, navigate, poll, capture
├── Hosting/
│   └── WebView2Host.cs               # + BuildThumbnailUrl, NavigateThumbnail, CapturePreviewAsync
├── Interop/
│   └── ArgbBitmap.cs                 # premultiply → Format32bppPargb (pure, tested)
└── Preview/…, Web/…                  # unchanged
src/ModelPreviewer.Viewer/
└── src/interactive-viewer.js         # renderer alpha:true; transparent bg in thumbnail mode
src/ModelPreviewer.Shell.Register/
└── Program.cs                        # register BOTH preview + thumbnail servers
tests/ModelPreviewer.Shell.Tests/
├── ThumbnailUrlTests.cs              # BuildThumbnailUrl
└── ArgbBitmapTests.cs                # premultiply
```

---

## Task 1: `BuildThumbnailUrl` (TDD) + `NavigateThumbnail`

**Files:**
- Test: `tests/ModelPreviewer.Shell.Tests/ThumbnailUrlTests.cs`
- Modify: `src/ModelPreviewer.Shell/Hosting/WebView2Host.cs`

- [ ] **Step 1: Write the failing test**

`tests/ModelPreviewer.Shell.Tests/ThumbnailUrlTests.cs`:
```csharp
using ModelPreviewer.Shell.Hosting;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class ThumbnailUrlTests
    {
        [Fact]
        public void BuildThumbnailUrl_BuildsExpectedUrl()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"C:\models\duck.glb", 256);
            Assert.Equal(
                "https://viewer.app/index.html?mode=thumbnail&model=https%3A%2F%2Fmodel.local%2Fduck.glb&size=256",
                url);
        }

        [Fact]
        public void BuildThumbnailUrl_UsesThumbnailMode()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"D:\x\a.fbx", 128);
            Assert.Contains("mode=thumbnail", url);
            Assert.Contains("size=128", url);
        }

        [Fact]
        public void BuildThumbnailUrl_EncodesSpaces()
        {
            var url = WebView2Host.BuildThumbnailUrl(@"C:\my models\cube.obj", 64);
            Assert.DoesNotContain(" ", url);
        }
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: FAIL — `BuildThumbnailUrl` does not exist.

- [ ] **Step 3: Implement on `WebView2Host`**

Append to the `WebView2Host` class in `src/ModelPreviewer.Shell/Hosting/WebView2Host.cs`:
```csharp
        /// <summary>Builds the viewer thumbnail URL for a model file + size. Pure.</summary>
        public static string BuildThumbnailUrl(string filePath, int size)
        {
            var fileName = System.IO.Path.GetFileName(filePath);
            var modelUrl = ModelOrigin + "/" + Uri.EscapeDataString(fileName);
            return ViewerOrigin + "/index.html?mode=thumbnail&model="
                + Uri.EscapeDataString(modelUrl) + "&size=" + size;
        }

        /// <summary>Navigates the viewer to the thumbnail URL for the given model + size.</summary>
        public void NavigateThumbnail(string filePath, int size)
        {
            webView.CoreWebView2.Navigate(BuildThumbnailUrl(filePath, size));
        }

        /// <summary>Captures the current WebView2 frame as a PNG into the stream.</summary>
        public async System.Threading.Tasks.Task CapturePngAsync(System.IO.Stream target)
        {
            await webView.CoreWebView2.CapturePreviewAsync(
                Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat.Png, target);
        }
```

- [ ] **Step 4: Run test to verify it passes**

```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: PASS (3 ThumbnailUrlTests + the existing 4 WebView2HostTests = 7).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Hosting/WebView2Host.cs tests/ModelPreviewer.Shell.Tests/ThumbnailUrlTests.cs
git commit -m "feat(thumb): thumbnail url builder + navigate + capture (tdd)"
```

---

## Task 2: `ArgbBitmap` premultiply helper (TDD)

Converts a captured PNG (straight alpha, `Format32bppArgb`) into a premultiplied `Format32bppPargb` bitmap so the shell respects the alpha channel.

**Files:**
- Test: `tests/ModelPreviewer.Shell.Tests/ArgbBitmapTests.cs`
- Create: `src/ModelPreviewer.Shell/Interop/ArgbBitmap.cs`

- [ ] **Step 1: Write the failing test**

`tests/ModelPreviewer.Shell.Tests/ArgbBitmapTests.cs`:
```csharp
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using ModelPreviewer.Shell.Interop;
using Xunit;

namespace ModelPreviewer.Shell.Tests
{
    public class ArgbBitmapTests
    {
        [Fact]
        public void Premultiply_Returns32bppPargb_WithPremultipliedPixels()
        {
            // One 50%-transparent red pixel (straight alpha 128).
            using var src = new Bitmap(1, 1, PixelFormat.Format32bppArgb);
            src.SetPixel(0, 0, Color.FromArgb(128, 255, 0, 0));

            using var dst = ArgbBitmap.Premultiply(src);

            Assert.Equal(PixelFormat.Format32bppPargb, dst.PixelFormat);
            var d = dst.GetPixel(0, 0);
            // Premultiplied: rgb *= alpha/255 → 255*128/255 = 128; alpha stays 128.
            Assert.Equal(128, d.A);
            Assert.Equal(128, d.R);
            Assert.Equal(0, d.G);
            Assert.Equal(0, d.B);
        }

        [Fact]
        public void Premultiply_KeepsOpaquePixels()
        {
            using var src = new Bitmap(1, 1, PixelFormat.Format32bppArgb);
            src.SetPixel(0, 0, Color.FromArgb(255, 10, 20, 30));
            using var dst = ArgbBitmap.Premultiply(src);
            var d = dst.GetPixel(0, 0);
            Assert.Equal(255, d.A);
            Assert.Equal(10, d.R);
        }
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: FAIL — `ArgbBitmap` does not exist.

- [ ] **Step 3: Implement `ArgbBitmap`**

`src/ModelPreviewer.Shell/Interop/ArgbBitmap.cs`:
```csharp
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace ModelPreviewer.Shell.Interop
{
    /// <summary>
    /// Produces a premultiplied 32bpp PARGD bitmap so the shell respects the
    /// thumbnail alpha channel (Explorer expects premultiplied alpha for
    /// WTSAT_ARGB thumbnails).
    /// </summary>
    public static class ArgbBitmap
    {
        public static Bitmap Premultiply(Bitmap source)
        {
            var dst = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppPargb);
            var rect = new Rectangle(0, 0, source.Width, source.Height);

            var srcBits = source.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var dstBits = dst.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppPargb);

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
```

- [ ] **Step 4: Run test to verify it passes**

```bash
cd "D:/projects/3D Preview"
dotnet test tests/ModelPreviewer.Shell.Tests/ModelPreviewer.Shell.Tests.csproj
```
Expected: PASS (2 ArgbBitmapTests + others = 9).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Interop/ArgbBitmap.cs tests/ModelPreviewer.Shell.Tests/ArgbBitmapTests.cs
git commit -m "feat(thumb): premultiply-to-pargb bitmap helper (tdd)"
```

---

## Task 3: Viewer — transparent thumbnail mode

Make the viewer render with a transparent background in thumbnail mode (so the captured PNG has alpha=0 where there's no model), keeping the dark background in interactive mode.

**Files:**
- Modify: `src/ModelPreviewer.Viewer/src/interactive-viewer.js`

- [ ] **Step 1: Enable alpha + mode-aware background**

In `src/ModelPreviewer.Viewer/src/interactive-viewer.js`, change the renderer + scene background. Replace:

```js
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  scene.background = new Color(0x222222);
```

with:

```js
  const isThumbnail = params.mode === 'thumbnail';
  const renderer = new WebGLRenderer({
    canvas, antialias: true, preserveDrawingBuffer: true, alpha: isThumbnail,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  if (isThumbnail)
  {
    // Transparent background so the captured PNG keeps alpha=0 around the model.
    renderer.setClearColor(0x000000, 0);
  }
  else
  {
    scene.background = new Color(0x222222);
  }
```

- [ ] **Step 2: Build the viewer bundle**

```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm run build
node scripts/copy-to-shell.js
```
Expected: Vite build succeeds; `Copied viewer build -> …/ModelPreviewer.Shell/Web`.

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/interactive-viewer.js
git commit -m "feat(thumb): viewer transparent background in thumbnail mode"
```

---

## Task 4: `ThumbnailForm` — offscreen WebView2 capture

A hidden, offscreen-positioned WinForms form that hosts a WebView2, navigates the viewer thumbnail URL, polls until loaded, captures a PNG, and exposes the premultiplied bitmap.

**Files:**
- Create: `src/ModelPreviewer.Shell/Thumbnails/ThumbnailForm.cs`

- [ ] **Step 1: Implement `ThumbnailForm`**

`src/ModelPreviewer.Shell/Thumbnails/ThumbnailForm.cs`:
```csharp
using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using ModelPreviewer.Shell.Hosting;
using ModelPreviewer.Shell.Interop;

namespace ModelPreviewer.Shell.Thumbnails
{
    /// <summary>
    /// Offscreen form that hosts a WebView2, renders the model in thumbnail mode,
    /// and captures a transparent PNG. Created and Run on a dedicated STA thread by
    /// ThumbnailCapture. Positioned offscreen but Visible so WebView2 composites.
    /// </summary>
    internal class ThumbnailForm : Form
    {
        private readonly WebView2 webView = new WebView2 { Dock = DockStyle.Fill };
        private readonly string modelPath;
        private readonly int size;

        public Bitmap Result { get; private set; }

        public ThumbnailForm(string modelPath, int size)
        {
            this.modelPath = modelPath;
            this.size = size;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000); // offscreen, but still a real visible window
            ClientSize = new Size(size, size);
            Text = "ModelPreviewer Thumbnail";
            Controls.Add(webView);
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                var host = new WebView2Host(webView);
                await host.InitializeAsync();
                webView.CoreWebView2Controller.DefaultBackgroundColor = Color.Transparent;
                host.RegisterModelFolder(Path.GetDirectoryName(modelPath) ?? string.Empty);
                host.NavigateThumbnail(modelPath, size);

                // Poll the viewer status until the model is loaded (or the capture deadline).
                var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(4);
                bool loaded = false;
                while (DateTime.UtcNow < deadline)
                {
                    await Task.Delay(100);
                    var s = await webView.CoreWebView2.ExecuteScriptAsync("window.__viewerStatus");
                    if (s != null && s.Contains("loaded")) { loaded = true; break; }
                }
                if (!loaded) { Result = null; return; }

                await Task.Delay(60); // let the single thumbnail frame paint

                using var ms = new MemoryStream();
                await host.CapturePngAsync(ms);
                ms.Position = 0;
                using var raw = new Bitmap(ms);
                Result = ArgbBitmap.Premultiply(raw);
            }
            catch
            {
                Result = null;
            }
            finally
            {
                Close(); // ends Application.Run on the worker thread
            }
        }
    }
}
```

- [ ] **Step 2: Build to verify it compiles**

```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug --no-incremental
```
Expected: build succeeds (0 errors).

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Thumbnails/ThumbnailForm.cs
git commit -m "feat(thumb): offscreen webview2 capture form"
```

---

## Task 5: `ThumbnailCapture` — worker STA thread + timeout

Writes the model stream to a temp file, runs `ThumbnailForm` on a dedicated STA thread with a WinForms message pump, and blocks the caller up to 5 s. Returns the bitmap or null.

**Files:**
- Create: `src/ModelPreviewer.Shell/Thumbnails/ThumbnailCapture.cs`

- [ ] **Step 1: Implement `ThumbnailCapture`**

`src/ModelPreviewer.Shell/Thumbnails/ThumbnailCapture.cs`:
```csharp
using System;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace ModelPreviewer.Shell.Thumbnails
{
    /// <summary>
    /// Runs the offscreen WebView2 thumbnail capture on a dedicated STA thread
    /// (WebView2 needs a message pump). Blocks the caller up to ~5 s.
    /// </summary>
    internal static class ThumbnailCapture
    {
        private const int TimeoutMs = 5000;

        /// <summary>
        /// Captures a thumbnail for the given model content stream. Returns null on
        /// any failure or timeout (caller → Explorer shows the default type icon).
        /// </summary>
        public static Bitmap Capture(Stream modelStream, string extension, int size)
        {
            if (modelStream == null || size <= 0) return null;

            string tempPath;
            try
            {
                tempPath = WriteTempModel(modelStream, extension);
            }
            catch { return null; }

            Bitmap result = null;
            var done = new ManualResetEvent(false);

            var thread = new Thread(() =>
            {
                try
                {
                    var form = new ThumbnailForm(tempPath, size);
                    form.FormClosed += (s, e) => done.Set();
                    Application.Run(form);
                    result = form.Result;
                }
                catch { result = null; }
                finally { done.Set(); }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();

            bool ok = done.WaitOne(TimeoutMs);
            if (!ok)
            {
                // Timed out: best-effort thread cleanup; the background thread will
                // finish on its own and be collected.
                return null;
            }
            return result;
        }

        private static string WriteTempModel(Stream stream, string extension)
        {
            var dir = Path.Combine(Path.GetTempPath(), "ModelPreviewer");
            Directory.CreateDirectory(dir);
            var path = Path.Combine(dir, "model" + Guid.NewGuid().ToString("N") + extension);
            using (var fs = File.Create(path)) { stream.CopyTo(fs); }
            return path;
        }
    }
}
```

- [ ] **Step 2: Build to verify it compiles**

```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug --no-incremental
```
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Thumbnails/ThumbnailCapture.cs
git commit -m "feat(thumb): sta worker + timeout capture orchestrator"
```

---

## Task 6: `ModelThumbnailProvider`s — one per extension

`SharpThumbnailHandler` is stream-based with no file extension, so we create six thin subclasses (one per extension), each hardcoding its extension. The shared base delegates to `ThumbnailCapture`.

**Files:**
- Create: `src/ModelPreviewer.Shell/Thumbnails/ModelThumbnailProviders.cs`

- [ ] **Step 1: Implement the base + six providers**

`src/ModelPreviewer.Shell/Thumbnails/ModelThumbnailProviders.cs`:
```csharp
using System.Drawing;
using System.Runtime.InteropServices;
using SharpShell.Attributes;
using SharpShell.SharpThumbnailHandler;

namespace ModelPreviewer.Shell.Thumbnails
{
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
```

- [ ] **Step 2: Build the shell**

```bash
cd "D:/projects/3D Preview"
dotnet build src/ModelPreviewer.Shell/ModelPreviewer.Shell.csproj -c Debug --no-incremental
```
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell/Thumbnails/ModelThumbnailProviders.cs
git commit -m "feat(thumb): per-extension sharpshell thumbnail providers"
```

---

## Task 7: Register both servers + manual test doc

Update the register tool to register BOTH the preview handler and the thumbnail provider, then document the manual test.

**Files:**
- Modify: `src/ModelPreviewer.Shell.Register/Program.cs`
- Modify: `docs/manual-test.md`

- [ ] **Step 1: Register the preview handler + all six thumbnail providers**

In `src/ModelPreviewer.Shell.Register/Program.cs`, replace the body of `Main` with logic that registers/unregisters the preview handler and all six thumbnail providers. Use this full file:

`src/ModelPreviewer.Shell.Register/Program.cs`:
```csharp
using System;
using ModelPreviewer.Shell.Preview;
using ModelPreviewer.Shell.Thumbnails;
using SharpShell.ServerRegistration;

namespace ModelPreviewer.Shell.Register
{
    internal static class Program
    {
        // All COM servers in the assembly: the preview handler + six per-extension
        // thumbnail providers. Each is instantiated on the STA thread (handlers
        // create WinForms host controls).
        private static readonly dynamic[] Servers =
        {
            new ModelPreviewHandler(),
            new GlbModelThumbnailProvider(),
            new GltfModelThumbnailProvider(),
            new ObjModelThumbnailProvider(),
            new StlModelThumbnailProvider(),
            new FbxModelThumbnailProvider(),
            new ThreeDsModelThumbnailProvider(),
        };

        [STAThread]
        private static int Main(string[] args)
        {
            var action = args.Length > 0 ? args[0].ToLowerInvariant() : "register";
            try
            {
                foreach (var server in Servers)
                {
                    if (action == "unregister")
                    {
                        ServerRegistrationManager.UnregisterServer(server, RegistrationType.OS64Bit);
                        ServerRegistrationManager.UninstallServer(server, RegistrationType.OS64Bit);
                    }
                    else
                    {
                        ServerRegistrationManager.InstallServer(server, RegistrationType.OS64Bit, codeBase: true);
                        ServerRegistrationManager.RegisterServer(server, RegistrationType.OS64Bit);
                    }
                }
                Console.WriteLine(action == "unregister"
                    ? "Unregistered 3D Model Preview (preview + thumbnails)."
                    : "Registered 3D Model Preview (preview + thumbnails, machine-wide, x64).");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Registration failed: " + ex.Message);
                return 1;
            }
        }
    }
}
```

> Note: `Servers` is typed `dynamic[]` because the only common base is the SharpShell `ISharpShellServer` interface, and `ServerRegistrationManager` accepts `ISharpShellServer`. Using `dynamic` keeps the array literal simple; the manager reflects on each instance's type. (If preferred, type it as `SharpShell.ISharpShellServer[]` instead.)

- [ ] **Step 2: Build the solution**

```bash
cd "D:/projects/3D Preview"
taskkill //f //im prevhost.exe 2>&1 | head -1
taskkill //f //im dllhost.exe 2>&1 | head -1   // thumbnail surrogate
dotnet build src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj -c Debug --no-incremental
```
Expected: build succeeds; `ModelPreviewer.Shell.Register.exe` rebuilt.

- [ ] **Step 3: Run all unit tests**

```bash
cd "D:/projects/3D Preview"
dotnet test src/ModelPreviewer.slnx
```
Expected: 9 tests pass (4 WebView2Host + 3 ThumbnailUrl + 2 ArgbBitmap).

- [ ] **Step 4: Append thumbnail steps to `docs/manual-test.md`**

Append to `docs/manual-test.md`:

```markdown

## Thumbnails (Phase 2b)

After (re)registering + restarting Explorer:

    src/ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe unregister
    src/ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe register
    taskkill /f /im explorer.exe ; start explorer.exe

Open a folder with 3D models, set view to **Large/Extra-large icons**, and check:

- [ ] `.glb`  — icon is the rendered model on a transparent background
- [ ] `.obj`, `.stl`, `.fbx`, `.3ds` — icon is the rendered model
- [ ] `.gltf` (self-contained) — renders; `.gltf` with external textures — geometry only
- [ ] First view is slow (~1 s/icon); subsequent views come from Windows thumbnail cache
- [ ] If a model is too big/slow, icon falls back to the default type icon (5 s timeout)

### If icons have a black/opaque background (alpha lost)

The premultiplied-PARGB + `GetHbitmap` path didn't preserve alpha on this Windows build. Switch to a 32bpp premultiplied DIB section: implement `IThumbnailProvider.GetThumbnail` directly on `ModelThumbnailProvider` (return the HBITMAP from `CreateDIBSection` with the premultiplied pixels and `WTSAT_ARGB`), bypassing `SharpThumbnailHandler.GetThumbnailImage`. The `ArgbBitmap` premultiply logic is reused.
```

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Shell.Register/Program.cs docs/manual-test.md
git commit -m "feat(thumb): register both servers + manual test steps"
```

---

## Phase 2b completion checklist

- [ ] `dotnet test` passes 9 tests.
- [ ] `dotnet build` succeeds; `Web/` bundle staged.
- [ ] Register tool registers both preview + thumbnail servers (no exception).
- [ ] In Explorer (Large icons), `.glb` shows a rendered model icon on a transparent background.
- [ ] `.obj`, `.stl`, `.fbx`, `.3ds` show rendered model icons.
- [ ] Slow/oversized models fall back to the default type icon within ~5 s (no explorer hang).

## Known integration risk (verify in Task 7 manual step)

- **Offscreen WebView2 capture:** the viewer renders one frame synchronously in thumbnail mode (not reliant on rAF), and `--disable-gpu` is already active, so `CapturePreview` is expected to return a real frame. Confirmed only by the manual Explorer test. If the offscreen-positioned window still doesn't composite, try making the form briefly visible (Opacity 1) instead of offscreen-positioning.
- **Alpha via `GetHbitmap`:** see the manual-test fallback (DIB section) if backgrounds are not transparent.
