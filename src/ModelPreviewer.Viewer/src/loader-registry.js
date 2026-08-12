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
