import { AnimationMixer, BoxGeometry, InstancedMesh, Mesh, MeshStandardMaterial, MeshNormalMaterial, Group, Object3D, Texture } from 'three';
import { vi } from 'vitest';
import { applyRenderMode, disposeModel, restoreOriginalMaterials, RENDER_MODES } from '../src/render-modes.js';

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
test('disposes shared resources and old render overrides before switching models', () => {
  const stage = new Group();
  const model = new Group();
  stage.add(model);
  const geometry = new BoxGeometry();
  const texture = new Texture();
  const material = new MeshStandardMaterial({ map: texture });
  const first = new Mesh(geometry, material);
  model.add(first, new Mesh(geometry, material));
  const mixer = new AnimationMixer(model);
  const stop = vi.spyOn(mixer, 'stopAllAction');
  const uncache = vi.spyOn(mixer, 'uncacheRoot');
  applyRenderMode(model, 'solid');
  const override = vi.spyOn(first.material, 'dispose');
  const disposals = [geometry, texture, material].map((resource) => vi.spyOn(resource, 'dispose'));
  applyRenderMode(model, 'wireframe');
  disposeModel(model, mixer);
  expect(override).toHaveBeenCalledTimes(1);
  for (const disposal of disposals) expect(disposal).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledOnce();
  expect(uncache).toHaveBeenCalledWith(model);
  expect(stage.children).toHaveLength(0);
});

test('卸载时释放实例专属资源及共享的几何和材质', () => {
  const root = new Group();
  const geometry = new BoxGeometry();
  const material = new MeshStandardMaterial();
  const instances = new InstancedMesh(geometry, material, 2);
  const morphTexture = new Texture();
  instances.morphTexture = morphTexture;
  root.add(instances, new Mesh(geometry, material));
  const disposals = [instances, morphTexture, geometry, material].map((resource) => vi.spyOn(resource, 'dispose'));
  disposeModel(root);
  for (const disposal of disposals) expect(disposal).toHaveBeenCalledTimes(1);
});
