# 3D Model Preview — Windows Explorer Extension

A Windows shell extension that adds **interactive 3D model preview** and **thumbnail generation** to File Explorer for OBJ, STL, glTF/GLB (incl. DRACO-compressed), FBX, and 3DS files.

Select a `.glb` in Explorer → see the model rendered in the Preview Pane, rotatable with the mouse. Switch to Large Icons view → each file shows a real 3D thumbnail instead of a generic icon.

---

## How it works

The extension has three layers, built across four phases:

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

**Key design choices** (hard-won through integration debugging):

| Decision | Why |
|---|---|
| WebView2 + Three.js (not native OpenGL) | Broad format support via Three.js loaders; interactive 3D for free; one renderer for both thumbnail and preview modes. |
| `.NET Framework 4.8` (not .NET 8) | Runtime is preinstalled on all modern Windows; no need to load .NET 8 into `explorer.exe`/`prevhost.exe`. |
| `DisableLowILProcessIsolation` | Preview handlers default to a low-integrity surrogate where WebView2 cannot launch its browser process. |
| `--disable-gpu` | In the shell surrogates, GPU compositing fails silently (white screen, starved rAF). Software compositing fixes both. |
| Per-use WebView2 environment | WebView2 environments are thread-affined and one-per-folder-per-process. A unique temp folder per use avoids both cross-thread and `ERROR_BUSY` issues. |
| Offscreen `WS_EX_NOACTIVATE` + hidden form | Thumbnail generation uses an offscreen WebView2 form that never steals focus from Explorer. |
| Transparent thumbnails (32bpp ARGB) | Thumbnails are rendered with `alpha:true` WebGL clear + transparent body CSS, captured as PNG, premultiplied to ARGB. |
| 6 per-extension thumbnail providers | SharpShell's stream-based `SharpThumbnailHandler` has no file path/extension, so one provider per extension (`.glb`, `.gltf`, `.obj`, `.stl`, `.fbx`, `.3ds`) hardcodes its format. |
| WiX v4 (not v7) | WiX v7 requires accepting the OSMF (paid) EULA; v4 is MIT-licensed and fully free. |

---

## Installation

### Prerequisites

- **Windows 10 (1809+) or Windows 11**, x64.
- **WebView2 Runtime** — preinstalled on Windows 11; on Windows 10 the installer will attempt to install it automatically (Evergreen bootstrapper, requires internet). If offline, install manually from [aka.ms/webview2](https://aka.ms/webview2).
- **Administrator privileges** for installation (per-machine COM registration).

### From a pre-built MSI

1. Double-click `ModelPreviewer.msi` (or `msiexec /i ModelPreviewer.msi`).
2. Accept the UAC prompt.
3. Restart Explorer (log off/on, or `taskkill /f /im explorer.exe && start explorer.exe`).
4. Open a folder with 3D models, enable the Preview Pane (View → Preview Pane), and select a model.

**To uninstall:** `msiexec /x ModelPreviewer.msi` or Settings → Apps → 3D Model Preview → Uninstall.

> **Code signing:** the MSI is currently **unsigned**. Windows SmartScreen will show "Unknown publisher" when downloading from the internet. For public/enterprise distribution, sign the MSI + DLL with an Authenticode certificate (see [Extension Points](#extension-points--future-work)).

---

## Building from source

### Prerequisites

| Tool | Version | Install |
|---|---|---|
| Node.js | 20+ | [nodejs.org](https://nodejs.org) |
| .NET SDK | 9.0+ (for building; targets net48) | [dotnet.microsoft.com](https://dotnet.microsoft.com) |
| VS 2022 / MSBuild | Community+ (for net48 targeting pack + WinForms) | [visualstudio.com](https://visualstudio.microsoft.com) |
| WiX Toolset v4 | `dotnet tool install -g wix --version 4.0.4` | (v7 has OSMF licensing — avoid) |

### Build the MSI

```powershell
git clone <repo-url>
cd 3D-Preview
powershell -ExecutionPolicy Bypass -File installer/build.ps1
# → installer/bin/ModelPreviewer.msi
```

`build.ps1` runs the full pipeline:
1. Builds the three.js viewer bundle (`npm run build` → `dist/`).
2. Stages it into `ModelPreviewer.Shell/Web/` (`copy-to-shell.js`).
3. Compiles the .NET solution (`dotnet build -c Release -p:Platform=x64`).
4. Generates WiX file components for the Web/ folder (PowerShell folder walker, excludes `test-models/`).
5. Downloads the WebView2 Evergreen bootstrapper (cached in `installer/assets/`).
6. Builds the MSI (`wix build`).

### Dev registration (fast iteration — no MSI rebuild per change)

For development, register the Debug build directly:

```powershell
# Kill shell surrogates so they release the DLL
taskkill /f /im explorer.exe
taskkill /f /im prevhost.exe
taskkill /f /im dllhost.exe

# Build
dotnet build src/ModelPreviewer.Shell.Register/ModelPreviewer.Shell.Register.csproj -c Debug

# Register (admin)
.\src\ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe register

# Restart Explorer
start explorer.exe
```

To unregister: `ModelPreviewer.Shell.Register.exe unregister`.

### Rebuild + redeploy MSI in one command

```powershell
powershell -ExecutionPolicy Bypass -File installer/redeploy.ps1
```

This script: builds the MSI → stops Explorer + surrogates → uninstalls old → installs new → verifies deployed DLL timestamp → restarts Explorer. Run as administrator.

---

## Project structure

```
3D Preview/
├── src/
│   ├── ModelPreviewer.slnx              # .NET solution (WiX v4 format)
│   ├── ModelPreviewer.Viewer/           # three.js viewer (Phase 1)
│   │   ├── src/
│   │   │   ├── main.js                  # entry point
│   │   │   ├── interactive-viewer.js    # scene, OrbitControls, toolbar, capture
│   │   │   ├── params.js                # URL param parsing         [tested]
│   │   │   ├── loader-registry.js       # extension → loader map     [tested]
│   │   │   ├── camera-framing.js        # bounding box → camera      [tested]
│   │   │   ├── render-modes.js          # textured/solid/wireframe/normals [tested]
│   │   │   ├── model-loader.js          # loadModel + DRACO wiring   [tested]
│   │   │   ├── lighting.js              # 3-point light + environment
│   │   │   ├── thumbnail.js             # thumbnail-ready signal
│   │   │   └── styles.css               # toolbar + layout
│   │   ├── public/test-models/          # smoke-test models per format
│   │   ├── scripts/copy-to-shell.js     # dist/ → ../ModelPreviewer.Shell/Web/
│   │   └── package.json
│   ├── ModelPreviewer.Shell/            # COM server DLL (Phase 2a/2b)
│   │   ├── Preview/
│   │   │   ├── ModelPreviewHandler.cs   # SharpPreviewHandler (IPreviewHandler)
│   │   │   └── ModelPreviewControl.cs   # UserControl hosting WebView2
│   │   ├── Thumbnails/
│   │   │   ├── ModelThumbnailProviders.cs # 6 per-extension SharpThumbnailHandler
│   │   │   ├── ThumbnailCapture.cs      # STA worker + timeout → Bitmap|null
│   │   │   └── ThumbnailForm.cs         # offscreen WebView2 form (hidden, no-focus)
│   │   ├── Hosting/
│   │   │   └── WebView2Host.cs          # lifecycle + virtual hosts + URL builders [tested]
│   │   ├── Interop/
│   │   │   └── ArgbBitmap.cs            # premultiply alpha for thumbnails     [tested]
│   │   ├── PreviewLog.cs                # file logger (%LOCALAPPDATA%\ModelPreviewer\)
│   │   └── ModelPreviewer.Shell.csproj
│   ├── ModelPreviewer.Shell.Register/   # console tool: register/unregister (admin)
│   │   ├── Program.cs
│   │   ├── app.manifest                 # requireAdministrator
│   │   └── ModelPreviewer.Shell.Register.csproj
│   └── ModelPreviewer.Shell.Web/        # (gitignored) staged viewer bundle → copied to output
├── installer/
│   ├── ModelPreviewer.wxs               # WiX v4 authoring (product, CAs, upgrade)
│   ├── build.ps1                        # full pipeline: viewer → shell → MSI
│   ├── redeploy.ps1                     # rebuild + reinstall + restart Explorer
│   └── assets/                          # (gitignored) WebView2 bootstrapper
├── tests/
│   └── ModelPreviewer.Shell.Tests/      # xUnit on net48
│       ├── WebView2HostTests.cs         # BuildPreviewUrl
│       ├── ThumbnailUrlTests.cs         # BuildThumbnailUrl
│       └── ArgbBitmapTests.cs           # premultiply
├── docs/
│   ├── manual-test.md                   # verification checklist
│   └── superpowers/
│       ├── specs/                       # design specs (4 phases)
│       └── plans/                       # implementation plans (4 phases)
└── README.md                            # this file
```

---

## Supported formats

| Format | Extensions | Notes |
|---|---|---|
| glTF (binary) | `.glb` | Self-contained; DRACO compression supported. |
| glTF (text) | `.gltf` | External `.bin`/`.png` resources load in preview; **thumbnails show geometry only** (stream-based handler has no folder access). |
| OBJ | `.obj` | Geometry only (no material `.mtl` in thumbnails). |
| STL | `.stl` | ASCII and binary. |
| FBX | `.fbx` | Binary and ASCII; static mesh (no animation playback). |
| 3DS | `.3ds` | Geometry (textures may be missing if not beside the file). |

---

## Extension points & future work

### Code signing (for distribution)
Add `signtool sign` to `build.ps1`:
```powershell
signtool sign /f cert.pfx /p $env:CERT_PASS /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 installer/bin/ModelPreviewer.msi
```
Sign both the MSI and `ModelPreviewer.Shell.dll`.

### Meshopt compression (KHR_meshopt_compression)
Currently only DRACO is configured. To support Meshopt-compressed glTF:
```js
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
loader.setMeshoptDecoder(MeshoptDecoder);
```
Add to `model-loader.js` alongside the DRACO setup.

### Animation playback
The viewer renders a static frame. To play skinned animation:
- In `interactive-viewer.js`, use `THREE.AnimationMixer` + `requestAnimationFrame` loop with `mixer.update(delta)`.
- For thumbnails, capture frame 0 (current behavior) or seek to a T-pose.

### Temp folder cleanup
Each WebView2 session creates a unique `%TEMP%\ModelPreviewer_wv2_<guid>\` folder. Add periodic cleanup (e.g., on handler startup, delete folders older than 24h).

### Cleanup diagnostic scaffolding
The `PreviewLog`, `window.__viewerStatus` / `window.__frames` globals, and the `ExecuteScriptAsync` probe in `ModelPreviewControl` were added during integration debugging. They're harmless but can be trimmed for production.

### Per-user registration
Currently per-machine (admin, HKLM). Windows 10/11 supports per-user COM (`HKCU\Software\Classes\CLSID`). Would require custom registration logic (SharpShell's registrar writes to HKLM only).

### Code-signed/themed thumbnail background
Currently transparent (user choice). For a system-themed background, read the Explorer accent color via `WM_DWMCOLORIZATIONCOLOR` and pass it to the viewer as a URL param.

### Localized installer UI
The WiX MSI uses default English UI. Add `WixUI_Localization` files for multi-language support.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Blank/white preview pane | Ensure WebView2 Runtime is installed (`aka.ms/webview2`). Check `%LOCALAPPDATA%\ModelPreviewer\preview.log`. |
| No thumbnails (default icons) | Kill `dllhost.exe` + restart Explorer. Large models may time out (5 s). |
| "Error in 3D Model Preview" | Check `preview.log` for the exception. Most common: large model timeout, or unsupported format variant. |
| Build: `Web/` missing warning | Run `npm run build` + `node scripts/copy-to-shell.js` in `ModelPreviewer.Viewer/` first. |
| Build: `bin/x64/Release` empty | Build with `-p:Platform=x64` (the `.slnx` has no x64 solution config; build the Register project directly). |
| Focus loss on file selection | Fixed via `WS_EX_NOACTIVATE` + `SetVisibleCore` on `ThumbnailForm`. If it recurs, verify the deployed DLL timestamp matches the build. |
| MSI install exit 1603 | Check `%TEMP%\mp_install.log`. Usually: insufficient privileges (run elevated) or DLL locked (stop Explorer first). |
| MSI install exit 1925 | Run as administrator (`-Verb RunAs` in `redeploy.ps1` handles this). |

---

## License

MIT. See [LICENSE](LICENSE).

WebView2 Runtime and the Evergreen bootstrapper are © Microsoft Corporation, distributed under their respective terms.
