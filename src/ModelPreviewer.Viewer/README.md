# ModelPreviewer.Viewer

Browser-based Three.js viewer for 3D models. Foundation of the Windows Explorer
3D preview extension; loads OBJ, STL, glTF/GLB (incl. DRACO-compressed), FBX, 3DS.

## Develop

    npm install
    npm run dev

Open a model, e.g.:

    http://localhost:5173/?mode=interactive&model=/test-models/duck.glb

URL parameters:
- `mode` — `interactive` (orbitable, with a toolbar) or `thumbnail` (render one frame, signal `thumbnail-ready`).
- `model` — path/URL to the model file (served from `public/` in dev, e.g. `/test-models/cube.obj`).
- `size` — thumbnail target size in px (16–1024, default 256).

## Test

    npm test          # unit tests (pure logic modules)
    npm run test:watch

## Build

    npm run build                       # -> dist/
    node scripts/copy-to-shell.js       # stage dist/ into ../ModelPreviewer.Shell/Web/

## Architecture

Pure, unit-tested logic (no DOM/WebGL):
- `src/params.js` — URL parameter parsing.
- `src/loader-registry.js` — extension -> Three.js loader mapping.
- `src/camera-framing.js` — fit camera to a model's bounding box.
- `src/render-modes.js` — textured / solid / wireframe / normals.
- `normalize()` in `src/model-loader.js` — uniform Object3D from any loader's output.

Integration (DOM/WebGL), verified via browser smoke tests:
- `src/model-loader.js` — `loadModel()` (URL) + DRACO wiring for glTF.
- `src/lighting.js` — 3-point light rig + PBR environment.
- `src/thumbnail.js` — `thumbnail-ready` signaling.
- `src/interactive-viewer.js` + `src/main.js` — scene, OrbitControls, toolbar.

DRACO-compressed glTF is decoded with a locally-vendored decoder under
`public/draco/` (offline). The decoder path is `/draco/`; a host embedding the
viewer must make it reachable at that path.

The viewer has no Windows/COM dependency; Phase 2 embeds the built bundle into a
WebView2-based shell extension.
