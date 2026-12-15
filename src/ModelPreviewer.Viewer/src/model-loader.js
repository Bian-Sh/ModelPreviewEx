import { FileLoader, LoadingManager, Mesh, MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { getLoaderForFile, getExtension } from './loader-registry.js';
import { modelResourceScope } from './model-resources.js';
import { disposeModel } from './render-modes.js';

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
    case 'glb': {
      const scene = loaderResult?.scene ?? loaderResult;
      if (loaderResult?.animations?.length) scene.userData.__animations = loaderResult.animations;
      return scene;
    }
    default:
      if (loaderResult?.animations?.length) loaderResult.userData.__animations = loaderResult.animations;
      return loaderResult;
  }
}

export function formatLoadError(url, err) {
  const msg = (err && err.message) ? err.message : String(err);
  if (/is not valid JSON|Unexpected token|<!doctype|<html/i.test(msg)) {
    return new Error(
      `无法读取模型「${url}」：返回的是网页，不是模型数据。`,
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

async function parseOBJ(loader, scope, source, signal) {
  if (typeof source !== 'string' || /^\s*</.test(source)) throw new Error('Unexpected HTML instead of OBJ');
  const libraries = await Promise.all([...source.matchAll(/^\s*mtllib[ \t]+([^\r\n]+)\s*$/gm)].map(async ([, reference]) => {
    try {
      const url = scope.resolve(reference.trim());
      const text = await new FileLoader(loader.manager).loadAsync(url);
      signal?.throwIfAborted();
      return new MTLLoader(loader.manager).parse(text, new URL('.', url).href);
    } catch (error) {
      if (signal?.aborted) throw error;
      return null;
    }
  }));
  signal?.throwIfAborted();
  loader.setMaterials({ create(name) {
    const library = libraries.findLast((entry) => entry && Object.hasOwn(entry.materialsInfo, name));
    return library?.create(name);
  } });
  return loader.parse(source);
}

export async function loadModel(url, { onProgress, onParse, signal } = {}) {
  signal?.throwIfAborted();
  const scope = modelResourceScope(url);
  const Loader = getLoaderForFile(scope.url);
  const manager = new LoadingManager().setURLModifier(scope.resolve);
  const embeddedUrls = new Set();
  manager.onPreviewBlobURL = (url) => embeddedUrls.add(url);
  function releaseEmbeddedUrls() {
    for (const url of embeddedUrls) URL.revokeObjectURL(url);
    embeddedUrls.clear();
  }
  const loader = new Loader(manager);
  const draco = loader instanceof GLTFLoader ? new DRACOLoader().setDecoderPath('/draco/') : null;
  if (draco) loader.setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);

  const { promise: ready, resolve: finish } = Promise.withResolvers();
  manager.onLoad = finish;
  function stopLoading() {
    manager.abort();
    releaseEmbeddedUrls();
    finish();
  }
  signal?.addEventListener('abort', stopLoading, { once: true });
  let root;
  manager.itemStart('model');
  try {
    const isObj = getExtension(scope.url) === 'obj';
    const source = await new FileLoader(manager).setResponseType(isObj ? 'text' : 'arraybuffer').loadAsync(scope.url, onProgress);
    signal?.throwIfAborted();
    onParse?.();
    signal?.throwIfAborted();
    const directory = new URL('.', scope.url).href;
    const result = isObj ? await parseOBJ(loader, scope, source, signal) :
      draco ? await loader.parseAsync(source, directory) : loader.parse(source, directory);
    root = normalize(result, scope.url);
    manager.itemEnd('model');
    await ready;
    signal?.throwIfAborted();
    return root;
  } catch (error) {
    if (root) disposeModel(root);
    throw formatLoadError(url, error);
  } finally {
    signal?.removeEventListener('abort', stopLoading);
    releaseEmbeddedUrls();
    draco?.dispose();
  }
}
