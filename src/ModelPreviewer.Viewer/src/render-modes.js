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
  restoreOriginalMaterials(root);
  const override = mode === 'solid' ? new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0.0 }) :
    mode === 'wireframe' ? new MeshBasicMaterial({ color: 0xb4c6bd, wireframe: true }) :
      mode === 'normals' ? new MeshNormalMaterial() : null;
  if (!override) return root;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    rememberOriginal(obj);
    obj.material = override;
  });
  return root;
}

export function restoreOriginalMaterials(root) {
  const overrides = new Set();
  root.traverse((obj) => {
    if (obj.isMesh && obj.userData[ORIGINAL_KEY] !== undefined) {
      if (obj.material !== obj.userData[ORIGINAL_KEY]) overrides.add(obj.material);
      obj.material = obj.userData[ORIGINAL_KEY];
      delete obj.userData[ORIGINAL_KEY];
    }
  });
  for (const material of overrides) material.dispose();
  return root;
}

export function disposeModel(root, mixer) {
  mixer?.stopAllAction();
  mixer?.uncacheRoot(root);
  restoreOriginalMaterials(root);
  const resources = new Set();
  const images = new Set();
  root.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    if (object.skeleton) resources.add(object.skeleton);
    if (object.isInstancedMesh) resources.add(object);
    for (const material of [object.material].flat().filter(Boolean)) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (!value?.isTexture) continue;
        resources.add(value);
        if (value.image?.close) images.add(value.image);
      }
    }
  });
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
  root.removeFromParent();
}
