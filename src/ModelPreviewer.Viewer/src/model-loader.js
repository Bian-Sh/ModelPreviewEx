import { Mesh, MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { getLoaderForFile, getExtension } from './loader-registry.js';

function defaultMaterial() {
  return new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.7, metalness: 0.0 });
}

// Converts a loader's raw output into a single THREE.Object3D, regardless of format.
export function normalize(loaderResult, filename) {
  const ext = getExtension(filename);
  switch (ext) {
    case 'stl':
      // STLLoader returns a BufferGeometry -> wrap in a mesh.
      if (loaderResult && loaderResult.isBufferGeometry) {
        return new Mesh(loaderResult, defaultMaterial());
      }
      return loaderResult;
        case 'gltf':
        case 'glb':
            // GLTFLoader returns { scene, animations, ... }.
            var scene = loaderResult && loaderResult.scene ? loaderResult.scene : loaderResult;
            if (loaderResult && loaderResult.animations && loaderResult.animations.length) {
                scene.userData.__animations = loaderResult.animations;
            }
            return scene;
        default:
            // OBJ / FBX / 3DS loaders return an Object3D (Group).
            // FBX may carry .animations on the Group.
            if (loaderResult && loaderResult.animations && loaderResult.animations.length) {
                loaderResult.userData.__animations = loaderResult.animations;
            }
            return loaderResult;
  }
}

// DRACO decoder is vendored locally (offline) under <root>/draco/.
// In dev (vite) it is served from /draco/. Phase 2's WebView2 host must make
// the decoder reachable at this path (virtual host mapping or a co-located folder).
const DRACO_DECODER_PATH = '/draco/';
let sharedDraco = null;
function getDracoLoader() {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath(DRACO_DECODER_PATH);
  }
  return sharedDraco;
}

// Translates opaque loader failures into actionable messages. Most importantly,
// when a model URL returns HTML (a 404, an SPA fallback, or a CORS block) the
// loader receives the HTML and tries to parse it, producing a confusing
// "Unexpected token '<'... is not valid JSON" error. Detect that signature and
// explain what actually happened.
export function formatLoadError(url, err) {
  const msg = (err && err.message) ? err.message : String(err);
  if (/is not valid JSON|Unexpected token|<!doctype|<html/i.test(msg)) {
    return new Error(
      `Файл модели не найден или недоступен по пути «${url}» ` +
      `(сервер вернул HTML вместо данных модели).`,
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

// Loads a model from a URL using the registry-selected loader.
// External resources (textures, .bin, .mtl) live next to the model, so the
// loader's path is set to the model's directory. The FILENAME (not the full
// URL) is passed to load(), because FileLoader prepends `this.path` to its
// argument — passing the full URL together with a path would double-resolve it
// (e.g. '/a//a/duck.glb') and 404. For glTF, DRACO-compressed meshes are
// decoded using a locally-vendored decoder.
export async function loadModel(url, { onProgress } = {}) {
  const filename = decodeURIComponent(url.split('/').pop().split('?')[0]);
  const base = url.includes('/') ? url.slice(0, url.lastIndexOf('/') + 1) : '';
  const Loader = getLoaderForFile(filename);
  const loader = new Loader();

    if (loader instanceof GLTFLoader) {
        loader.setDRACOLoader(getDracoLoader());
        loader.setMeshoptDecoder(MeshoptDecoder);
    }

  if (base) loader.setPath(base); // FileLoader prepends this to `filename` below
  if (base && typeof loader.setResourcePath === 'function') {
    loader.setResourcePath(base); // explicit resource dir (TDSLoader, GLTFLoader)
  } else if (base && 'resourcePath' in loader) {
    loader.resourcePath = base;
  }

  return new Promise((resolve, reject) => {
    loader.load(
      filename,
      (result) => resolve(normalize(result, filename)),
      onProgress,
      (err) => reject(formatLoadError(url, err)),
    );
  });
}
