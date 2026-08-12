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
