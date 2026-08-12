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
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    rememberOriginal(obj);
    switch (mode) {
      case 'textured':
        obj.material = obj.userData[ORIGINAL_KEY];
        break;
      case 'solid':
        obj.material = new MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.6, metalness: 0.0 });
        break;
      case 'wireframe':
        obj.material = new MeshBasicMaterial({ color: 0x222222, wireframe: true });
        break;
      case 'normals':
        obj.material = new MeshNormalMaterial();
        break;
    }
  });
  return root;
}

export function restoreOriginalMaterials(root) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.userData[ORIGINAL_KEY] !== undefined) {
      obj.material = obj.userData[ORIGINAL_KEY];
      delete obj.userData[ORIGINAL_KEY];
    }
  });
  return root;
}
