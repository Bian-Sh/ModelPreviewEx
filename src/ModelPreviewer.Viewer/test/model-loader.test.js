import { BufferGeometry, Mesh, Scene, Group } from 'three';
import { normalize, formatLoadError } from '../src/model-loader.js';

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

test('formatLoadError explains an HTML/JSON-parse failure', () => {
  const err = new Error("Unexpected token '<', \"<!doctype \"... is not valid JSON");
  const out = formatLoadError('/test-models/duck.gltf', err);
  expect(out.message).toMatch(/не найден или недоступен/i);
  expect(out.message).toContain('/test-models/duck.gltf');
});

test('formatLoadError passes through unrelated errors unchanged', () => {
  const err = new Error('network down');
  expect(formatLoadError('/x.obj', err)).toBe(err);
});
