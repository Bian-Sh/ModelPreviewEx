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
