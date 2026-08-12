# Manual test: 3D Model Preview (Phase 2a + 2b)

## One-time install (admin)

Build everything, then run the registration tool elevated:

    cd "D:/projects/3D Preview"
    dotnet build src/ModelPreviewer.slnx -c Debug
    src/ModelPreviewer.Shell.Register/bin/Debug/ModelPreviewer.Shell.Register.exe register

(UAC prompt appears — machine-wide COM registration.)

To remove:

    src/ModelPreviewer.Shell.Register/bin/Debug/ModelPreviewer.Shell.Register.exe unregister

After (un)registering, restart Explorer so it reloads the preview handler list:

    taskkill //f //im explorer.exe && start explorer.exe

## Verify in Explorer

1. Open Explorer and enable the Preview Pane (View → Preview Pane).
2. Put test models where Explorer can see them, e.g. copy a few from
   `src/ModelPreviewer.Viewer/public/test-models/` to a local folder.
3. Select each file in turn and confirm a 3D preview appears in the pane:

   - [ ] `.glb`  — renders, drag to rotate, wheel to zoom (DRACO path exercised)
   - [ ] `.gltf` — renders (external textures beside it load)
   - [ ] `.obj`  — renders
   - [ ] `.stl`  — renders
   - [ ] `.fbx`  — renders
   - [ ] `.3ds`  — renders (untextured is OK)

4. Toolbar: the four render-mode buttons and "toggle light" work.
5. Resize the Preview Pane — the canvas resizes with it.

## How it works

When you select a model, Explorer instantiates the `ModelPreviewHandler` COM
server (in `prevhost.exe`). It hosts a WebView2 control, maps two virtual hosts:

- `https://viewer.app` → the Phase 1 viewer bundle (next to the DLL)
- `https://model.local` → the selected file's parent folder

…and navigates the unchanged Phase 1 viewer to
`https://viewer.app/index.html?mode=interactive&model=https://model.local/<file>`.

## Troubleshooting

- **Blank pane / no preview:** re-run `register`; restart Explorer
  (`taskkill //f //im explorer.exe && start explorer.exe`). Check the handler is
  registered: `reg query "HKCR\.glb\shellex\{8895b1c6-b41f-4c1c-a562-0d564250836f}"`
  (the IPreviewHandler CLSID) — it should list `{8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B}`.
- **"Не найден WebView2 Runtime" message:** install the Evergreen Runtime from
  https://aka.ms/webview2.
- **Build fails on `Web/` missing:** run the Phase 1 viewer
  `npm run build` + `node scripts/copy-to-shell.js` first.
- **Register tool fails with handle-creation error:** the constructor creates a
  WinForms control on the STA thread; if that fails in the console host, change
  `ModelPreviewer.Shell.Register` csproj `<OutputType>` to `WinExe` (same code,
  no console window) and rebuild.

## Thumbnails (Phase 2b)

After (re)registering + restarting Explorer:

    src\ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe unregister
    src\ModelPreviewer.Shell.Register\bin\Debug\ModelPreviewer.Shell.Register.exe register
    taskkill /f /im explorer.exe ; start explorer.exe

Open a folder with 3D models, set view to **Large/Extra-large icons**, and check:

- [ ] `.glb`  — icon is the rendered model on a transparent background
- [ ] `.obj`, `.stl`, `.fbx`, `.3ds` — icon is the rendered model
- [ ] `.gltf` (self-contained) — renders; `.gltf` with external textures — geometry only
- [ ] First generation is slow (~1 s/icon); subsequent views come from the Windows thumbnail cache
- [ ] If a model is too big/slow, icon falls back to the default type icon (5 s timeout)

### If icons have a black/opaque background (alpha lost)

The premultiplied-Argb + `GetHbitmap` path didn't preserve alpha on this Windows build. Switch to a 32bpp premultiplied DIB section: implement `IThumbnailProvider.GetThumbnail` directly on the provider (return an HBITMAP from `CreateDIBSection` with premultiplied pixels and `WTSAT_ARGB`), bypassing `SharpThumbnailHandler.GetThumbnailImage`. The `ArgbBitmap` premultiply logic is reused.

## Installer (Phase 3)

Build the MSI from the repo root:

    powershell -ExecutionPolicy Bypass -File installer/build.ps1
    # -> installer/bin/ModelPreviewer.msi

**Install (admin):** double-click `installer/bin/ModelPreviewer.msi` (UAC -> yes), or:
    msiexec /i installer\bin\ModelPreviewer.msi /l*v install.log

Then restart Explorer so it reloads the shell extension:
    taskkill /f /im explorer.exe ; start explorer.exe

After install, the preview pane + thumbnails work **without** running `Register.exe`
manually — the installer's custom action registered all 7 COM servers.

**Uninstall:**
    msiexec /x installer\bin\ModelPreviewer.msi

Verify uninstall removed `C:\Program Files\ModelPreviewer\` and the COM CLSID keys
(`reg query "HKCR\CLSID\{8F3B7E2A-1C4D-4E5F-9A6B-7C8D9E0F1A2B}"` -> not found).

**Upgrade:** build a newer MSI (bump `<Package Version>`), install over the old one —
the major-upgrade unregisters the old version, installs + registers the new.
