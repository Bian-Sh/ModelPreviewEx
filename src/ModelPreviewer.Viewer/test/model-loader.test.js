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
