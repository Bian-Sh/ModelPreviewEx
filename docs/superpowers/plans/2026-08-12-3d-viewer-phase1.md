# 3D Model Viewer — Phase 1 (Three.js Viewer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone, browser-testable Three.js viewer that loads OBJ/STL/glTF/GLB/FBX/3DS models in two modes (`thumbnail` and `interactive`) and produces a bundled build the Windows shell extension will embed later.

**Architecture:** A pure-web viewer (no Windows/COM dependency) with a clean separation between pure, unit-tested logic modules (param parsing, loader registry, camera framing, render modes, result normalization) and integration modules (scene orchestration, lighting, thumbnail signaling). The viewer reads its mode/model/size from URL query string and renders into a `<canvas>`. Vite bundles it into a single self-contained `dist/` folder.

**Tech Stack:** Node 24, three@0.185.1, fflate (FBX dependency), Vite 8 (build/dev), Vitest 4 (unit tests).

---

## Scope note (read this first)

This is **Phase 1 of a multi-phase project** defined in `docs/superpowers/specs/2026-08-12-3d-model-explorer-preview-design.md`.

- **In scope (this plan):** `src/ModelPreviewer.Viewer/` — the web viewer, both modes, unit tests, smoke tests on real models, production bundle.
- **Deferred to later plans:** WebView2 hosting, `IThumbnailProvider`/`IPreviewHandler` COM providers, WiX installer.

Phase 1 is independently valuable and independently testable: `npm run dev` opens a working browser viewer; `npm test` runs unit tests.

---

## File structure (Phase 1)

All paths relative to repository root `D:\projects\3D Preview`.

```
src/ModelPreviewer.Viewer/
├── package.json                 # deps + scripts
├── vite.config.js               # production build config (base: './')
├── vitest.config.js             # unit test config (node env)
├── index.html                   # app shell: #app, #canvas, #toolbar, #error
├── public/
│   └── test-models/             # smoke-test models (one per format)
│       ├── cube.obj             # hand-authored
│       ├── slotted_disk.stl     # downloaded
│       ├── duck.glb             # downloaded
│       ├── nurbs.fbx            # downloaded
│       └── portalgun.3ds        # downloaded
├── src/
│   ├── main.js                  # entry: parse params, start viewer
│   ├── params.js                # parseViewerParams(search)         [tested]
│   ├── loader-registry.js       # extension → Three.js loader        [tested]
│   ├── camera-framing.js        # computeFraming(box, opts)          [tested]
│   ├── render-modes.js          # applyRenderMode(root, mode)        [tested]
│   ├── model-loader.js          # normalize() [tested] + loadModel()
│   ├── lighting.js              # setupLighting(scene, renderer)
│   ├── thumbnail.js             # signalThumbnailReady()
│   ├── interactive-viewer.js    # scene/OrbitControls/toolbar wiring
│   └── styles.css               # toolbar + layout
└── test/
    ├── params.test.js
    ├── loader-registry.test.js
    ├── camera-framing.test.js
    ├── render-modes.test.js
    └── model-loader.test.js
```

**Module boundaries:**
- Pure logic (`params`, `loader-registry`, `camera-framing`, `render-modes`, `normalize` in `model-loader`) — no DOM, no WebGL, fully unit-tested.
- Integration (`lighting`, `thumbnail`, `interactive-viewer`, `main`) — DOM/WebGL; verified via browser smoke tests + the build succeeding.

---

## Task 1: Scaffold the viewer project

**Files:**
- Create: `src/ModelPreviewer.Viewer/package.json`
- Create: `src/ModelPreviewer.Viewer/vite.config.js`
- Create: `src/ModelPreviewer.Viewer/vitest.config.js`
- Modify: `.gitignore` (add `dist/`)

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "@model-previewer/viewer",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "fflate": "^0.8.2",
    "three": "0.185.1"
  },
  "devDependencies": {
    "vite": "^8.2.1",
    "vitest": "^4.1.10"
  }
}
```

- [ ] **Step 2: Create `vite.config.js`**

```js
import { defineConfig } from 'vite';

// Production build emits a self-contained bundle using relative paths,
// so the shell extension can load it via file:// / virtual host mapping.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
```

- [ ] **Step 3: Create `vitest.config.js`**

```js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    globals: true,
  },
});
```

- [ ] **Step 4: Add `dist/` to `.gitignore`**

Append this line to the root `.gitignore` (it already ignores `node_modules/`):

```
# ----- viewer build output -----
dist/
```

- [ ] **Step 5: Install dependencies**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm install
```
Expected: install completes; `node_modules/three/package.json` and `node_modules/fflate/package.json` exist; no errors.

- [ ] **Step 6: Verify the toolchain resolves**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm ls three fflate vite vitest
```
Expected: lists `three@0.185.1`, `fflate@…`, `vite@8.x`, `vitest@4.x` with no `(missing)` markers and exit code 0.

- [ ] **Step 7: Commit**

```bash
cd "D:/projects/3D Preview"
git add .gitignore src/ModelPreviewer.Viewer/package.json src/ModelPreviewer.Viewer/package-lock.json src/ModelPreviewer.Viewer/vite.config.js src/ModelPreviewer.Viewer/vitest.config.js
git commit -m "feat(viewer): scaffold three.js viewer project"
```

---

## Task 2: URL parameter parsing (TDD)

**Files:**
- Test: `src/ModelPreviewer.Viewer/test/params.test.js`
- Create: `src/ModelPreviewer.Viewer/src/params.js`

- [ ] **Step 1: Write the failing test**

`src/ModelPreviewer.Viewer/test/params.test.js`:
```js
import { parseViewerParams } from '../src/params.js';

test('parses interactive mode, model and size', () => {
  const p = parseViewerParams('?mode=interactive&model=foo.gltf&size=512');
  expect(p).toEqual({ mode: 'interactive', model: 'foo.gltf', size: 512 });
});

test('defaults to thumbnail mode, null model, size 256', () => {
  expect(parseViewerParams('')).toEqual({ mode: 'thumbnail', model: null, size: 256 });
});

test('rejects unknown mode, clamps oversized size', () => {
  const p = parseViewerParams('?mode=bogus&size=99999');
  expect(p.mode).toBe('thumbnail');
  expect(p.size).toBe(1024);
});

test('falls back to default size on non-numeric size', () => {
  expect(parseViewerParams('?size=abc').size).toBe(256);
});

test('clamps undersized size', () => {
  expect(parseViewerParams('?size=2').size).toBe(16);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/params.test.js
```
Expected: FAIL — `parseViewerParams` is not exported (module not found).

- [ ] **Step 3: Implement `src/params.js`**

```js
const ALLOWED_MODES = new Set(['thumbnail', 'interactive']);
const DEFAULT_SIZE = 256;
const MIN_SIZE = 16;
const MAX_SIZE = 1024;

function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function parseViewerParams(search = '') {
  const params = new URLSearchParams(search || '');
  const rawMode = (params.get('mode') || 'thumbnail').toLowerCase();
  const model = params.get('model');
  const size = clampInt(params.get('size'), MIN_SIZE, MAX_SIZE, DEFAULT_SIZE);
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : 'thumbnail';
  return { mode, model, size };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/params.test.js
```
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/params.js src/ModelPreviewer.Viewer/test/params.test.js
git commit -m "feat(viewer): url parameter parsing"
```

---

## Task 3: Loader registry (TDD)

**Files:**
- Test: `src/ModelPreviewer.Viewer/test/loader-registry.test.js`
- Create: `src/ModelPreviewer.Viewer/src/loader-registry.js`

- [ ] **Step 1: Write the failing test**

`src/ModelPreviewer.Viewer/test/loader-registry.test.js`:
```js
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import {
  getExtension,
  isSupported,
  getLoaderForFile,
  supportedExtensions,
} from '../src/loader-registry.js';

test('getExtension is case-insensitive and strips query/hash', () => {
  expect(getExtension('cube.OBJ')).toBe('obj');
  expect(getExtension('a/b/c.gltf?x=1')).toBe('gltf');
  expect(getExtension('m.glb#frag')).toBe('glb');
  expect(getExtension('noext')).toBe('');
});

test('isSupported true for known formats', () => {
  expect(isSupported('x.gltf')).toBe(true);
  expect(isSupported('x.3ds')).toBe(true);
  expect(isSupported('x.txt')).toBe(false);
});

test('getLoaderForFile returns the right loader constructor', () => {
  expect(getLoaderForFile('m.obj')).toBe(OBJLoader);
  expect(getLoaderForFile('m.stl')).toBe(STLLoader);
  expect(getLoaderForFile('m.gltf')).toBe(GLTFLoader);
  expect(getLoaderForFile('m.glb')).toBe(GLTFLoader);
  expect(getLoaderForFile('m.fbx')).toBe(FBXLoader);
  expect(getLoaderForFile('m.3ds')).toBe(TDSLoader);
});

test('getLoaderForFile throws on unsupported extension', () => {
  expect(() => getLoaderForFile('m.txt')).toThrow(/Unsupported file extension/);
});

test('supportedExtensions lists all five formats', () => {
  const exts = supportedExtensions();
  expect(exts).toEqual(expect.arrayContaining(['obj', 'stl', 'gltf', 'glb', 'fbx', '3ds']));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/loader-registry.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/loader-registry.js`**

```js
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';

const REGISTRY = {
  obj: OBJLoader,
  stl: STLLoader,
  gltf: GLTFLoader,
  glb: GLTFLoader,
  fbx: FBXLoader,
  '3ds': TDSLoader,
};

export function getExtension(filename) {
  const clean = String(filename).split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  return idx === -1 ? '' : clean.slice(idx + 1).toLowerCase();
}

export function isSupported(filename) {
  return getExtension(filename) in REGISTRY;
}

export function getLoaderForFile(filename) {
  const ext = getExtension(filename);
  const Loader = REGISTRY[ext];
  if (!Loader) throw new Error(`Unsupported file extension: "${ext}"`);
  return Loader;
}

export function supportedExtensions() {
  return Object.keys(REGISTRY).sort();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/loader-registry.test.js
```
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/loader-registry.js src/ModelPreviewer.Viewer/test/loader-registry.test.js
git commit -m "feat(viewer): loader registry for obj/stl/gltf/glb/fbx/3ds"
```

---

## Task 4: Camera framing from bounding box (TDD)

**Files:**
- Test: `src/ModelPreviewer.Viewer/test/camera-framing.test.js`
- Create: `src/ModelPreviewer.Viewer/src/camera-framing.js`

- [ ] **Step 1: Write the failing test**

`src/ModelPreviewer.Viewer/test/camera-framing.test.js`:
```js
import { Box3, Vector3 } from 'three';
import { computeFraming } from '../src/camera-framing.js';

test('frames a centered 2x2x2 cube at origin', () => {
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const f = computeFraming(box, { fovDegrees: 45, aspect: 1, padding: 1.1 });

  expect(f.target.x).toBeCloseTo(0, 5);
  expect(f.target.y).toBeCloseTo(0, 5);
  expect(f.target.z).toBeCloseTo(0, 5);

  // distance = radius / tan(22.5deg); radius = 1 * 1.1 = 1.1
  expect(f.distance).toBeCloseTo(1.1 / Math.tan(Math.PI / 8), 4);

  // camera offset along normalized (1, 0.6, 1) scaled by distance
  const dir = new Vector3(1, 0.6, 1).normalize();
  expect(f.position.x).toBeCloseTo(dir.x * f.distance, 4);
  expect(f.position.y).toBeCloseTo(dir.y * f.distance, 4);
  expect(f.position.z).toBeCloseTo(dir.z * f.distance, 4);
});

test('degenerate box does not divide by zero', () => {
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(0, 0, 0));
  const f = computeFraming(box);
  expect(Number.isFinite(f.distance)).toBe(true);
  expect(Number.isFinite(f.position.x)).toBe(true);
});

test('portrait (narrow) aspect requires more distance than landscape (wide)', () => {
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const portrait = computeFraming(box, { aspect: 0.5 }).distance;
  const landscape = computeFraming(box, { aspect: 2 }).distance;
  // A narrow window must fit the model's width, so the camera backs up farther.
  expect(portrait).toBeGreaterThan(landscape);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/camera-framing.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/camera-framing.js`**

```js
import { Vector3, MathUtils } from 'three';

// Computes a camera position/target that fits the given bounding box on screen.
// The camera is placed along a fixed 3/4 view direction (1, 0.6, 1).
export function computeFraming(box, { fovDegrees = 45, aspect = 1, padding = 1.1 } = {}) {
  const target = new Vector3();
  box.getCenter(target);

  const size = new Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
  const radius = (maxDim / 2) * padding;

  const halfFov = MathUtils.degToRad(fovDegrees) / 2;
  const tanHalf = Math.tan(halfFov);
  const distanceV = radius / tanHalf;            // fit vertically
  const distanceH = radius / (tanHalf * aspect); // fit horizontally
  const distance = Math.max(distanceV, distanceH);

  const dir = new Vector3(1, 0.6, 1).normalize();
  const position = target.clone().add(dir.multiplyScalar(distance));

  return { position, target, distance, radius };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/camera-framing.test.js
```
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/camera-framing.js src/ModelPreviewer.Viewer/test/camera-framing.test.js
git commit -m "feat(viewer): camera framing from bounding box"
```

---

## Task 5: Render modes (TDD)

**Files:**
- Test: `src/ModelPreviewer.Viewer/test/render-modes.test.js`
- Create: `src/ModelPreviewer.Viewer/src/render-modes.js`

- [ ] **Step 1: Write the failing test**

`src/ModelPreviewer.Viewer/test/render-modes.test.js`:
```js
import { Mesh, MeshStandardMaterial, MeshNormalMaterial, Group, Object3D } from 'three';
import { applyRenderMode, restoreOriginalMaterials, RENDER_MODES } from '../src/render-modes.js';

function makeRootWithMesh() {
  const root = new Group();
  const mesh = new Mesh(undefined, new MeshStandardMaterial({ color: 0x123456 }));
  mesh.name = 'm';
  root.add(mesh);
  return { root, mesh };
}

test('RENDER_MODES lists the four modes', () => {
  expect(RENDER_MODES).toEqual(['textured', 'solid', 'wireframe', 'normals']);
});

test('wireframe mode swaps to a wireframe material', () => {
  const { root, mesh } = makeRootWithMesh();
  applyRenderMode(root, 'wireframe');
  expect(mesh.material.wireframe).toBe(true);
});

test('normals mode swaps to MeshNormalMaterial', () => {
  const { root, mesh } = makeRootWithMesh();
  applyRenderMode(root, 'normals');
  expect(mesh.material).toBeInstanceOf(MeshNormalMaterial);
});

test('textured mode restores the original material', () => {
  const { root, mesh } = makeRootWithMesh();
  const original = mesh.material;
  applyRenderMode(root, 'wireframe');
  applyRenderMode(root, 'textured');
  expect(mesh.material).toBe(original);
});

test('non-mesh children are ignored', () => {
  const root = new Group();
  const light = new Object3D();
  root.add(light);
  expect(() => applyRenderMode(root, 'solid')).not.toThrow();
});

test('unknown mode throws', () => {
  const { root } = makeRootWithMesh();
  expect(() => applyRenderMode(root, 'bogus')).toThrow(/Unknown render mode/);
});

test('restoreOriginalMaterials clears memoized originals', () => {
  const { root, mesh } = makeRootWithMesh();
  const original = mesh.material;
  applyRenderMode(root, 'wireframe');
  restoreOriginalMaterials(root);
  expect(mesh.material).toBe(original);
  expect(mesh.userData.__originalMaterial).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/render-modes.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/render-modes.js`**

```js
import { MeshStandardMaterial, MeshBasicMaterial, MeshNormalMaterial } from 'three';

export const RENDER_MODES = Object.freeze(['textured', 'solid', 'wireframe', 'normals']);
const ORIGINAL_KEY = '__originalMaterial';

function rememberOriginal(mesh) {
  if (mesh.userData[ORIGINAL_KEY] === undefined) {
    mesh.userData[ORIGINAL_KEY] = mesh.material;
  }
}

export function applyRenderMode(root, mode) {
  if (!RENDER_MODES.includes(mode)) {
    throw new Error(`Unknown render mode: ${mode}`);
  }
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    rememberOriginal(obj);
    switch (mode) {
      case 'textured':
        obj.material = obj.userData[ORIGINAL_KEY];
        break;
      case 'solid':
        obj.material = new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0.0 });
        break;
      case 'wireframe':
        obj.material = new MeshBasicMaterial({ color: 0x222222, wireframe: true });
        break;
      case 'normals':
        obj.material = new MeshNormalMaterial();
        break;
    }
  });
  return root;
}

export function restoreOriginalMaterials(root) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.userData[ORIGINAL_KEY] !== undefined) {
      obj.material = obj.userData[ORIGINAL_KEY];
      delete obj.userData[ORIGINAL_KEY];
    }
  });
  return root;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/render-modes.test.js
```
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/render-modes.js src/ModelPreviewer.Viewer/test/render-modes.test.js
git commit -m "feat(viewer): render modes (textured/solid/wireframe/normals)"
```

---

## Task 6: Model loader — normalize (TDD) + loadModel

**Files:**
- Test: `src/ModelPreviewer.Viewer/test/model-loader.test.js`
- Create: `src/ModelPreviewer.Viewer/src/model-loader.js`

- [ ] **Step 1: Write the failing test**

`src/ModelPreviewer.Viewer/test/model-loader.test.js`:
```js
import { BufferGeometry, Mesh, Scene, Group } from 'three';
import { normalize } from '../src/model-loader.js';

test('stl BufferGeometry is wrapped in a mesh', () => {
  const geo = new BufferGeometry();
  const result = normalize(geo, 'cube.stl');
  expect(result).toBeInstanceOf(Mesh);
  expect(result.geometry).toBe(geo);
});

test('gltf result object yields its scene', () => {
  const scene = new Scene();
  const result = normalize({ scene, animations: [] }, 'x.glb');
  expect(result).toBe(scene);
});

test('obj group passes through unchanged', () => {
  const group = new Group();
  expect(normalize(group, 'x.obj')).toBe(group);
});

test('fbx group passes through unchanged', () => {
  const group = new Group();
  expect(normalize(group, 'x.fbx')).toBe(group);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/model-loader.test.js
```
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/model-loader.js`**

```js
import { Mesh, MeshStandardMaterial } from 'three';
import { getLoaderForFile, getExtension } from './loader-registry.js';

function defaultMaterial() {
  return new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.7, metalness: 0.0 });
}

// Converts a loader's raw output into a single THREE.Object3D, regardless of format.
export function normalize(loaderResult, filename) {
  const ext = getExtension(filename);
  switch (ext) {
    case 'stl':
      // STLLoader returns a BufferGeometry → wrap in a mesh.
      if (loaderResult && loaderResult.isBufferGeometry) {
        return new Mesh(loaderResult, defaultMaterial());
      }
      return loaderResult;
    case 'gltf':
    case 'glb':
      // GLTFLoader returns { scene, animations, ... }.
      return loaderResult && loaderResult.scene ? loaderResult.scene : loaderResult;
    default:
      // OBJ / FBX / 3DS loaders return an Object3D (Group).
      return loaderResult;
  }
}

// Loads a model from a URL using the registry-selected loader.
// `base` (the model's directory) is passed to the loader so relative texture
// paths (glTF / FBX / 3DS) resolve next to the model.
export async function loadModel(url, { onProgress } = {}) {
  const filename = decodeURIComponent(url.split('/').pop().split('?')[0]);
  const Loader = getLoaderForFile(filename);
  const loader = new Loader();
  const base = url.includes('/') ? url.slice(0, url.lastIndexOf('/') + 1) : '';
  if (typeof loader.setResourcePath === 'function') loader.setResourcePath(base);
  else if ('resourcePath' in loader) loader.resourcePath = base;
  if (typeof loader.setPath === 'function' && base) loader.setPath(base);

  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (result) => resolve(normalize(result, filename)),
      onProgress,
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
    );
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npx vitest run test/model-loader.test.js
```
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/model-loader.js src/ModelPreviewer.Viewer/test/model-loader.test.js
git commit -m "feat(viewer): model loader with format normalization"
```

---

## Task 7: Lighting setup

**Files:**
- Create: `src/ModelPreviewer.Viewer/src/lighting.js`

- [ ] **Step 1: Implement `src/lighting.js`**

```js
import { DirectionalLight, AmbientLight, Group, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// PMREM environment textures are cached per-renderer (building them is expensive).
const envCache = new WeakMap();

function applyEnvironment(renderer, scene, enabled) {
  if (!enabled) {
    scene.environment = null;
    return;
  }
  if (!envCache.has(renderer)) {
    const pmrem = new PMREMGenerator(renderer);
    const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    envCache.set(renderer, tex);
  }
  scene.environment = envCache.get(renderer);
}

// Sets up a 3-point light rig + a PBR environment map for realistic shading.
// Returns { group, setEnabled } so callers can toggle the rig and env together.
export function setupLighting(scene, renderer, { enabled = true } = {}) {
  const group = new Group();
  group.name = '__lighting';

  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 6, 5);
  group.add(key);

  const fill = new DirectionalLight(0xb0c4de, 0.8);
  fill.position.set(-5, 2, -3);
  group.add(fill);

  const rim = new DirectionalLight(0xffffff, 1.0);
  rim.position.set(0, 3, -6);
  group.add(rim);

  group.add(new AmbientLight(0xffffff, 0.25));
  scene.add(group);

  applyEnvironment(renderer, scene, enabled);

  return {
    group,
    setEnabled(value) {
      group.visible = !!value;
      applyEnvironment(renderer, scene, value);
    },
  };
}
```

- [ ] **Step 2: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/lighting.js
git commit -m "feat(viewer): 3-point lighting + environment map"
```

> Visual verification of lighting happens in Task 9's browser smoke test (lighting is wired into the viewer there). No standalone assertion is possible without a WebGL context.

---

## Task 8: Thumbnail signaling

**Files:**
- Create: `src/ModelPreviewer.Viewer/src/thumbnail.js`

- [ ] **Step 1: Implement `src/thumbnail.js`**

```js
// Notifies the host (parent window / WebView2) that the model has been loaded,
// the camera is framed, and one frame has been rendered. In Phase 2 the C# host
// will call CoreWebView2.CapturePreview() upon receiving this message; here we
// only signal readiness so the viewer stays web-only and testable.
export function signalThumbnailReady() {
  const message = { source: 'model-previewer', type: 'thumbnail-ready' };
  // Observable from a parent page (e.g. dev tooling) or the WebView2 host.
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    window.parent.postMessage(message, '*');
  }
  if (typeof window !== 'undefined') {
    window.postMessage(message, '*');
  }
  return message;
}
```

- [ ] **Step 2: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/src/thumbnail.js
git commit -m "feat(viewer): thumbnail-ready signaling"
```

---

## Task 9: Interactive viewer + main entry + styles

This task wires everything together into a working browser app with both modes.

**Files:**
- Create: `src/ModelPreviewer.Viewer/index.html`
- Create: `src/ModelPreviewer.Viewer/src/interactive-viewer.js`
- Create: `src/ModelPreviewer.Viewer/src/main.js`
- Create: `src/ModelPreviewer.Viewer/src/styles.css`

- [ ] **Step 1: Create `index.html`**

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>3D Model Preview</title>
  </head>
  <body>
    <div id="app">
      <canvas id="canvas"></canvas>
      <div id="toolbar"></div>
      <div id="error"></div>
    </div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Create `src/styles.css`**

```css
:root {
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: #1c1c1c; color: #eee; font-family: system-ui, sans-serif; }
#app { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
#canvas { display: block; width: 100%; height: 100%; }
#toolbar {
  position: absolute; left: 8px; top: 8px; display: flex; gap: 6px; flex-wrap: wrap;
  padding: 6px; background: rgba(0, 0, 0, 0.45); border-radius: 6px;
}
#toolbar button {
  font-size: 12px; padding: 4px 8px; border: 1px solid #555; border-radius: 4px;
  background: #2a2a2a; color: #eee; cursor: pointer;
}
#toolbar button:hover { background: #3a3a3a; }
#error {
  position: absolute; left: 12px; right: 12px; bottom: 12px; display: none;
  padding: 8px 10px; background: #5a1e1e; color: #ffd6d6; border-radius: 6px;
}
```

- [ ] **Step 3: Create `src/interactive-viewer.js`**

```js
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Box3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeFraming } from './camera-framing.js';
import { applyRenderMode } from './render-modes.js';
import { setupLighting } from './lighting.js';
import { loadModel } from './model-loader.js';
import { signalThumbnailReady } from './thumbnail.js';

function buildToolbar(container, { onRenderMode, onToggleLight }) {
  const toolbar = container.querySelector('#toolbar');
  toolbar.innerHTML = '';
  for (const mode of ['textured', 'solid', 'wireframe', 'normals']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = mode;
    btn.addEventListener('click', () => onRenderMode(mode));
    toolbar.appendChild(btn);
  }
  const lightBtn = document.createElement('button');
  lightBtn.type = 'button';
  lightBtn.textContent = 'toggle light';
  lightBtn.addEventListener('click', () => onToggleLight());
  toolbar.appendChild(lightBtn);
}

function showError(container, message) {
  const el = container.querySelector('#error');
  el.textContent = message || '';
  el.style.display = message ? 'block' : 'none';
}

// Boots the renderer/scene/camera, loads the model, and either renders a single
// frame (thumbnail mode) or runs an interactive loop with a toolbar.
export async function startViewer({ canvas, container, params }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  scene.background = new Color(0x222222);

  const camera = new PerspectiveCamera(45, 1, 0.01, 5000);

  const lighting = setupLighting(scene, renderer, { enabled: true });

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0;
  const tick = () => {
    controls.update();
    renderer.render(scene, camera);
    if (params.mode === 'interactive') raf = requestAnimationFrame(tick);
  };

  let modelRoot = null;
  if (params.model) {
    try {
      modelRoot = await loadModel(params.model);
      scene.add(modelRoot);
      const box = new Box3().setFromObject(modelRoot);
      const frame = computeFraming(box, { fovDegrees: camera.fov, aspect: camera.aspect });
      camera.position.copy(frame.position);
      controls.target.copy(frame.target);
      camera.lookAt(frame.target);
      controls.update();
    } catch (err) {
      showError(container, `Не удалось загрузить модель: ${err.message || err}`);
    }
  }

  if (params.mode === 'thumbnail') {
    renderer.render(scene, camera);
    signalThumbnailReady();
  } else {
    buildToolbar(container, {
      onRenderMode: (m) => { if (modelRoot) { applyRenderMode(modelRoot, m); } },
      onToggleLight: () => lighting.setEnabled(!lighting.group.visible),
    });
    tick();
  }

  return {
    renderer, scene, camera, controls,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); },
  };
}
```

- [ ] **Step 4: Create `src/main.js`**

```js
import { parseViewerParams } from './params.js';
import { startViewer } from './interactive-viewer.js';
import './styles.css';

const params = parseViewerParams(window.location.search);
const canvas = document.getElementById('canvas');
const container = document.getElementById('app');
startViewer({ canvas, container, params });
```

- [ ] **Step 5: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/index.html src/ModelPreviewer.Viewer/src/interactive-viewer.js src/ModelPreviewer.Viewer/src/main.js src/ModelPreviewer.Viewer/src/styles.css
git commit -m "feat(viewer): interactive viewer + main entry + styles"
```

---

## Task 10: Test models + format smoke test

**Files:**
- Create: `src/ModelPreviewer.Viewer/public/test-models/cube.obj` (hand-authored)
- Download into `src/ModelPreviewer.Viewer/public/test-models/`: `slotted_disk.stl`, `duck.glb`, `nurbs.fbx`, `portalgun.3ds`

- [ ] **Step 1: Hand-author `public/test-models/cube.obj`**

Create `src/ModelPreviewer.Viewer/public/test-models/cube.obj`:
```
# hand-authored unit cube
v -0.5 -0.5 -0.5
v  0.5 -0.5 -0.5
v  0.5  0.5 -0.5
v -0.5  0.5 -0.5
v -0.5 -0.5  0.5
v  0.5 -0.5  0.5
v  0.5  0.5  0.5
v -0.5  0.5  0.5
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 2 6 7 3
f 3 7 8 4
f 4 8 5 1
```

- [ ] **Step 2: Download the other four test models**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer/public/test-models"
curl -L -o slotted_disk.stl "https://raw.githubusercontent.com/mrdoob/three.js/r185/examples/models/stl/ascii/slotted_disk.stl"
curl -L -o duck.glb        "https://raw.githubusercontent.com/mrdoob/three.js/r185/examples/models/gltf/duck.glb"
curl -L -o nurbs.fbx       "https://raw.githubusercontent.com/mrdoob/three.js/r185/examples/models/fbx/nurbs.fbx"
curl -L -o portalgun.3ds   "https://raw.githubusercontent.com/mrdoob/three.js/r185/examples/models/3ds/portalgun/portalgun.3ds"
ls -la
```
Expected: five files listed (`cube.obj`, `slotted_disk.stl`, `duck.glb`, `nurbs.fbx`, `portalgun.3ds`) each with non-zero size. `nurbs.fbx` ≈ tens of KB; `duck.glb` ≈ 32 KB; `portalgun.3ds` ≈ 119 KB; `slotted_disk.stl` ≈ 80 KB.

> `portalgun.3ds` references textures in a sibling folder that we intentionally do not download; the loader will still parse the geometry (it will render untextured/grey). This is acceptable for a loader smoke test.

- [ ] **Step 3: Commit the test models**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/public/test-models
git commit -m "test(viewer): add smoke-test models for all five formats"
```

- [ ] **Step 4: Browser smoke test — start the dev server**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm run dev
```
Expected: Vite prints a local URL such as `http://localhost:5173/`. Keep the server running for the next step.

- [ ] **Step 5: Browser smoke test — verify each format (interactive)**

In a browser, open each URL and confirm the model renders and is orbitable (drag = rotate, wheel = zoom, right-drag = pan). The four render-mode buttons and "toggle light" button should work:

- `http://localhost:5173/?mode=interactive&model=/test-models/cube.obj`
- `http://localhost:5173/?mode=interactive&model=/test-models/slotted_disk.stl`
- `http://localhost:5173/?mode=interactive&model=/test-models/duck.glb`
- `http://localhost:5173/?mode=interactive&model=/test-models/nurbs.fbx`
- `http://localhost:5173/?mode=interactive&model=/test-models/portalgun.3ds`

Expected: in each, a model appears, camera-framed, with the toolbar visible.

- [ ] **Step 6: Browser smoke test — verify thumbnail mode**

Open `http://localhost:5173/?mode=thumbnail&model=/test-models/duck.glb`. Open DevTools Console. Expected: a single rendered frame is visible (no animation loop), and a `MessageEvent` with `{ source: 'model-previewer', type: 'thumbnail-ready' }` appears in the console (posted to `window`).

- [ ] **Step 7: Stop the dev server**

Press `Ctrl+C` in the terminal running `npm run dev`.

---

## Task 11: Production build + shell-staging script

**Files:**
- Create: `src/ModelPreviewer.Viewer/scripts/copy-to-shell.js`

- [ ] **Step 1: Build the production bundle**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
npm run build
```
Expected: Vite creates `dist/` containing `index.html` and a hashed JS/CSS bundle; build exits 0 with no errors.

- [ ] **Step 2: Verify the bundle is self-contained**

Open `dist/index.html` directly in a browser via `file://` (e.g. double-click it). Expected: the page loads without console errors about module resolution (because `base: './'` produced relative asset URLs). The canvas will be empty (no `model` param) but there must be **no module-loading errors**.

- [ ] **Step 3: Create the copy-to-shell staging script**

`src/ModelPreviewer.Viewer/scripts/copy-to-shell.js`:
```js
// Copies the built viewer (dist/) into the shell project's embedded Web/ folder,
// where the .NET COM server embeds it as resources. Run after `npm run build`.
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const viewerRoot = resolve(here, '..');
const src = resolve(viewerRoot, 'dist');
const dest = resolve(viewerRoot, '../ModelPreviewer.Shell/Web');

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
await cp(src, dest, { recursive: true });
console.log(`Copied viewer build → ${dest}`);
```

- [ ] **Step 4: Run the staging script (dry validation)**

Run:
```bash
cd "D:/projects/3D Preview/src/ModelPreviewer.Viewer"
node scripts/copy-to-shell.js
ls -la ../ModelPreviewer.Shell/Web
```
Expected: prints `Copied viewer build → .../ModelPreviewer.Shell/Web` and lists the staged `index.html` + bundle. (The `ModelPreviewer.Shell/` project itself is created in Phase 2; the `Web/` folder is gitignored, so nothing is committed here.)

- [ ] **Step 5: Commit the staging script**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/scripts/copy-to-shell.js
git commit -m "build(viewer): copy-to-shell staging script"
```

---

## Task 12: Viewer README

**Files:**
- Create: `src/ModelPreviewer.Viewer/README.md`

- [ ] **Step 1: Create `src/ModelPreviewer.Viewer/README.md`**

```markdown
# ModelPreviewer.Viewer

Browser-based Three.js viewer for 3D models. Foundation of the Windows Explorer
3D preview extension; loads OBJ, STL, glTF/GLB, FBX, 3DS.

## Develop

    npm install
    npm run dev

Open a model, e.g.:

    http://localhost:5173/?mode=interactive&model=/test-models/duck.glb

URL parameters:
- `mode` — `interactive` (default-ish; orbitable, with toolbar) or `thumbnail` (render one frame, signal `thumbnail-ready`).
- `model` — path/URL to the model file (served from `public/` in dev, e.g. `/test-models/cube.obj`).
- `size` — thumbnail target size in px (16–1024, default 256).

## Test

    npm test          # unit tests (pure logic modules)
    npm run test:watch

## Build

    npm run build                       # → dist/
    node scripts/copy-to-shell.js       # stage dist/ into ../ModelPreviewer.Shell/Web/

## Architecture

- `src/params.js`, `src/loader-registry.js`, `src/camera-framing.js`,
  `src/render-modes.js`, `normalize()` in `src/model-loader.js` — pure logic,
  fully unit-tested.
- `src/lighting.js`, `src/thumbnail.js`, `src/interactive-viewer.js`,
  `src/main.js` — DOM/WebGL integration, verified via browser smoke tests.

The viewer has no Windows/COM dependency; Phase 2 embeds the built bundle into
a WebView2-based shell extension.
```

- [ ] **Step 2: Commit**

```bash
cd "D:/projects/3D Preview"
git add src/ModelPreviewer.Viewer/README.md
git commit -m "docs(viewer): README"
```

---

## Implementation notes (deviations discovered during execution)

These were found while executing the plan and applied to both the code and this plan to keep them in sync:

1. **Vitest globals (Task 1):** `vitest.config.js` must set `test.globals: true`, because the test files use `test(...)`/`expect(...)` as globals. Added.
2. **`clampInt` null/empty fallback (Task 2):** `Number(null) === 0` and `Number('') === 0`, so a missing `size` clamped to the minimum (16) instead of the default (256). Added an explicit null/undefined/empty-string → fallback check.
3. **DRACO support for glTF (Tasks 6 & 10):** The canonical glTF smoke model (`duck.glb`) uses KHR_draco_mesh_compression. A viewer without DRACO support silently fails on a large share of real `.glb` files, which is dishonest "glTF support". Therefore DRACO is now supported:
   - The DRACO decoder files (`draco_decoder.js`, `draco_decoder.wasm`, `draco_wasm_wrapper.js`) are vendored locally under `public/draco/` (offline, per spec) from `node_modules/three/examples/jsm/libs/draco/`.
   - `src/model-loader.js` attaches a shared `DRACOLoader` (decoder path `/draco/`) to every `GLTFLoader`.
   - **Phase 2 note:** the WebView2 host must make the decoder reachable at `/draco/` (virtual host mapping or a folder co-located with the viewer bundle), since `/draco/` is absolute and won't resolve over `file://` without a host.
   - Headless (Node) verification cannot exercise DRACO (it needs browser `fetch` + worker), so DRACO glb and the DOM-dependent `.3ds` path are verified only in a browser.

### Verification status (automated, no browser)

- `npm test`: **24/24 unit tests pass** (params 5, loader-registry 5, camera-framing 3, render-modes 7, model-loader 4).
- `npm run build`: **succeeds** (27 modules → ~707 KB / 183 KB gzip bundle).
- Headless loader parse (throwaway script): `cube.obj`, `slotted_disk.stl`, `nurbs.fbx` parse cleanly. `duck.glb` (DRACO) and `portalgun.3ds` (DOM-dependent) require a browser.
- Dev server (`vite`) serves `200` for the viewer page, all 5 model files, `/draco/draco_decoder.wasm`, and the transformed `src/main.js`.

### Verification status (requires a browser — manual)

Still pending a human run with `npm run dev`:
- Each of the 5 formats renders & is orbitable in `interactive` mode.
- `thumbnail` mode renders one frame and posts `thumbnail-ready` (visible in DevTools console).
- Render-mode buttons + lighting toggle work.

---

## Phase 1 completion checklist

- [ ] `npm test` passes (params, loader-registry, camera-framing, render-modes, model-loader — 24 tests total).
- [ ] `npm run build` produces a self-contained `dist/`.
- [ ] All five formats load in `interactive` mode in the browser (Task 10 Step 5).
- [ ] `thumbnail` mode renders one frame and posts `thumbnail-ready` (Task 10 Step 6).
- [ ] Render-mode buttons and lighting toggle work in the toolbar.
- [ ] `node scripts/copy-to-shell.js` stages the build into `../ModelPreviewer.Shell/Web/`.
