# 3D Model Preview — Windows Explorer Extension

A Windows shell extension that adds **interactive 3D model preview** and **thumbnail generation** to File Explorer for OBJ, STL, glTF/GLB (incl. DRACO and Meshopt compression, skeletal animation playback), FBX, and 3DS files.

Select a `.glb` in Explorer → see the model rendered in the Preview Pane, rotatable with the mouse. Switch to Large Icons view → each file shows a real 3D thumbnail instead of a generic icon.

---

## How it works

```
┌──────────────────────────────────────────────────────────┐
│  Explorer.exe                                            │
│    ├─ Preview Pane  ──► IPreviewHandler (prevhost.exe)   │
│    └─ Icon view    ──► IThumbnailProvider (dllhost.exe)  │
└───────────────────────────┬──────────────────────────────┘
                            │  COM (SharpShell)
                            ▼
┌──────────────────────────────────────────────────────────┐
│  ModelPreviewer.Shell.dll  (.NET Framework 4.8, x64)     │
│    ├─ ModelPreviewHandler      → WebView2 → viewer        │
│    ├─ *ModelThumbnailProvider  → offscreen WebView2       │
│    │                              → CapturePreview → HBITMAP│
│    └─ WebView2Host              → shared lifecycle logic  │
└───────────────────────────┬──────────────────────────────┘
                            │  virtual hosts (WebView2)
                            ▼
┌──────────────────────────────────────────────────────────┐
│  three.js viewer (ModelPreviewer.Viewer)                 │
│    loads model from https://model.local/<file>           │
│    renders via WebGL (OrbitControls, lighting, modes)    │
│    bundle served from https://viewer.app/ → Web/ folder  │
└──────────────────────────────────────────────────────────┘
```

The extension uses two virtual hosts in WebView2:
- **`https://viewer.app`** — maps to the viewer bundle (`Web/` folder, shipped with the DLL).
- **`https://model.local`** — maps to the selected file's parent folder, so the model loads via standard HTTP fetch and external textures resolve relative to the file.

### Preview Pane (`IPreviewHandler`)

When a model file is selected, Explorer instantiates `ModelPreviewHandler` (a SharpShell `SharpPreviewHandler`) in the `prevhost.exe` surrogate. It creates a WebView2 control, maps the two virtual hosts, and navigates the viewer to:

```
https://viewer.app/index.html?mode=interactive&model=https://model.local/<file>
```

The viewer loads the model, frames the camera to the bounding box, and starts an interactive render loop with OrbitControls.

### Thumbnails (`IThumbnailProvider`)

When Explorer needs an icon for a model file (Large Icons view), it instantiates a `SharpThumbnailHandler` subclass (one per extension) in `dllhost.exe`. The handler:
1. Writes the file stream to a temp file.
2. Spins up a dedicated STA thread with a hidden, non-activating WinForms form hosting an offscreen WebView2.
3. Navigates the viewer in thumbnail mode, polls `window.__viewerStatus` until the model is loaded.
4. Calls `CapturePreview` → PNG stream → premultiplied ARGB bitmap → returned to SharpShell → HBITMAP.
5. Hard timeout of 5 seconds — if exceeded, Explorer shows the default file-type icon.

Windows caches thumbnails in `thumbcache.db`, so generation is one-time per file.

---

## Installation

### Prerequisites

- **Windows 10 (1809+) or Windows 11**, x64.
- **WebView2 Runtime** — preinstalled on Windows 11; on Windows 10 the installer will attempt to install it automatically (Evergreen bootstrapper, requires internet). If offline, install manually from [aka.ms/webview2](https://aka.ms/webview2).
- **Administrator privileges** for installation (per-machine COM registration).

### From a pre-built MSI

1. Double-click `ModelPreviewer.msi` (or run `msiexec /i ModelPreviewer.msi`).
2. Accept the UAC prompt.
3. Restart Explorer (`taskkill /f /im explorer.exe && start explorer.exe`, or log off/on).
4. Open a folder with 3D models, enable the Preview Pane, select a model.

**Uninstall:** `msiexec /x ModelPreviewer.msi` or Settings → Apps.

---

## Building from source

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20+ | |
| .NET SDK | 9.0+ | builds .NET Framework 4.8 targets (needs targeting pack from VS) |
| Visual Studio 2022 | Community+ | provides MSBuild, net48 targeting pack, WinForms |
| WiX Toolset v4 | `dotnet tool install -g wix --version 4.0.4` | v7 has OSMF licensing — avoid |

### Build the MSI

```powershell
git clone <repo-url>
cd 3D-Preview
powershell -ExecutionPolicy Bypass -File installer/build.ps1
# → installer/bin/ModelPreviewer.msi
```

`build.ps1` runs the full pipeline:
1. Builds the three.js viewer bundle (`npm run build` → `dist/`).
2. Stages it into `ModelPreviewer.Shell/Web/`.
3. Compiles the .NET solution (`dotnet build -c Release -p:Platform=x64`).
4. Generates WiX file components for the Web/ folder.
5. Downloads the WebView2 Evergreen bootstrapper (cached).
6. Builds the MSI.

### Dev registration (fast iteration)

For development, register the Debug build directly (no MSI rebuild per change):

```powershell
taskkill /f /im explorer.exe
taskkill /f /im prevhost.exe
taskkill /f /im dllhost.exe
dotnet build src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj -c Debug
.\src\ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe register
start explorer.exe
```

Unregister: `ModelPreviewer.Shell.Register.exe unregister`.

### Rebuild + reinstall MSI in one command

```powershell
powershell -ExecutionPolicy Bypass -File installer/redeploy.ps1
```

This stops Explorer, uninstalls the old version, installs the new MSI, restarts Explorer.

---

## Project structure

```
3D-Preview/
├── src/
│   ├── ModelPreviewer.slnx              # .NET solution
│   ├── ModelPreviewer.Viewer/           # three.js viewer
│   │   ├── src/
│   │   │   ├── main.js                  # entry point
│   │   │   ├── interactive-viewer.js    # scene, OrbitControls, animation, toolbar
│   │   │   ├── params.js                # URL param parsing
│   │   │   ├── loader-registry.js       # extension → Three.js loader map
│   │   │   ├── camera-framing.js        # bounding box → camera
│   │   │   ├── render-modes.js          # textured/solid/wireframe/normals
│   │   │   ├── model-loader.js          # loadModel + DRACO + Meshopt
│   │   │   ├── lighting.js              # 3-point light + environment
│   │   │   └── thumbnail.js             # thumbnail-ready signal
│   │   ├── public/test-models/          # one model per format
│   │   └── package.json
│   ├── ModelPreviewer.Shell/            # COM server DLL
│   │   ├── Preview/
│   │   │   ├── ModelPreviewHandler.cs   # SharpPreviewHandler
│   │   │   └── ModelPreviewControl.cs   # UserControl hosting WebView2
│   │   ├── Thumbnails/
│   │   │   ├── ModelThumbnailProviders.cs  # 6 per-extension providers
│   │   │   ├── ThumbnailCapture.cs      # STA worker + timeout
│   │   │   └── ThumbnailForm.cs         # offscreen WebView2 (hidden, no-focus)
│   │   ├── Hosting/WebView2Host.cs      # lifecycle + virtual hosts + URL builders
│   │   └── Interop/ArgbBitmap.cs        # premultiply alpha for thumbnails
│   ├── ModelPreviewer.Shell.Register/   # register/unregister console tool
│   └── ModelPreviewer.Shell.Web/        # (gitignored) staged viewer bundle
├── installer/
│   ├── ModelPreviewer.wxs               # WiX v4 authoring
│   ├── build.ps1                        # full pipeline
│   └── redeploy.ps1                     # rebuild + reinstall + restart
├── tests/
│   └── ModelPreviewer.Shell.Tests/      # xUnit
├── docs/manual-test.md                  # verification checklist
└── README.md
```

---

## Supported formats

| Format | Extensions | Notes |
|---|---|---|
| glTF | `.glb` `.gltf` | DRACO + Meshopt compression; skeletal animation playback (preview pane). |
| Wavefront OBJ | `.obj` | Geometry only. |
| Stereolithography | `.stl` | ASCII and binary. |
| Autodesk FBX | `.fbx` | Static mesh + animation playback. |
| 3D Studio | `.3ds` | Geometry (textures may be missing). |

---

## Adding a new file format

To support a new 3D format (e.g., `.ply`):

**1. Add a Three.js loader** — check if Three.js ships a loader for the format in `three/addons/loaders/`. If yes, proceed.

**2. Register the loader** in `src/ModelPreviewer.Viewer/src/loader-registry.js`:

```js
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';

const REGISTRY = {
  obj: OBJLoader,
  stl: STLLoader,
  gltf: GLTFLoader,
  glb: GLTFLoader,
  fbx: FBXLoader,
  '3ds': TDSLoader,
  ply: PLYLoader,                          // ← add
};
```

**3. Handle the loader's return type** in `src/ModelPreviewer.Viewer/src/model-loader.js` `normalize()`:

Some loaders return a `Group` (OBJ, FBX, 3DS), some return `BufferGeometry` (STL, PLY), some return `{ scene, animations }` (glTF). Add a `case` if the return type differs:

```js
case 'ply':
    if (loaderResult && loaderResult.isBufferGeometry) {
        return new Mesh(loaderResult, defaultMaterial());  // same as STL
    }
    return loaderResult;
```

**4. Add a thumbnail provider** in `src/ModelPreviewer.Shell/Thumbnails/ModelThumbnailProviders.cs`:

```csharp
[ComVisible(true)]
[Guid("<new-guid>")]
[DisplayName("3D Model Thumbnail (PLY)")]
[COMServerAssociation(AssociationType.FileExtension, ".ply")]
public class PlyModelThumbnailProvider : ModelThumbnailProviderBase
{ protected override string FileExtension => ".ply"; }
```

**5. Register the new provider** in `src/ModelPreviewer.Shell.Register/Program.cs`:

```csharp
private static readonly SharpShell.ISharpShellServer[] Servers =
{
    new ModelPreviewHandler(),
    new GlbModelThumbnailProvider(),
    // ...
    new PlyModelThumbnailProvider(),       // ← add
};
```

**6. Build + test:**

```powershell
cd src/ModelPreviewer.Viewer && npm run build && node scripts/copy-to-shell.js && cd ../..
dotnet build src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj -c Debug -p:Platform=x64
.\src\ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe register
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Blank/white preview pane | Ensure WebView2 Runtime is installed. Check `%LOCALAPPDATA%\ModelPreviewer\preview.log`. |
| No thumbnails (default icons) | Kill `dllhost.exe` + restart Explorer. Large models may time out (5 s). |
| "Error in 3D Model Preview" | Check `preview.log`. Most common: unsupported format variant or file unreadable. |
| Build: `Web/` missing | Run `npm run build` + `node scripts/copy-to-shell.js` in the viewer first. |
| MSI install fails (exit 1603) | Check `%TEMP%\mp_install.log`. Run as admin. Stop Explorer first. |
| Focus loss on file selection | Verify deployed DLL is fresh (check `(Get-Item 'C:\Program Files\ModelPreviewer\ModelPreviewer.Shell.dll').LastWriteTime`). |

---

## License

MIT. See [LICENSE](LICENSE).

WebView2 Runtime and Evergreen bootstrapper are © Microsoft Corporation, distributed under their respective terms. Three.js is © Mr.doob and contributors, under the MIT license.
