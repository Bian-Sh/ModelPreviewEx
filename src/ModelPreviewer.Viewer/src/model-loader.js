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
      // STLLoader returns a BufferGeometry -> wrap in a mesh.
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
