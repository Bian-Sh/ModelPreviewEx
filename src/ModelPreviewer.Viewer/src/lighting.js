import { DirectionalLight, AmbientLight, Group, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// PMREM environment textures are cached per-renderer (building them is expensive).
const envCache = new WeakMap();

function applyEnvironment(renderer, scene, enabled) {
  if (!enabled) {
    scene.environment = null;
    return;
  }
  if (!envCache.has(renderer)) {
    const pmrem = new PMREMGenerator(renderer);
    const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    envCache.set(renderer, tex);
  }
  scene.environment = envCache.get(renderer);
}

// Sets up a 3-point light rig + a PBR environment map for realistic shading.
// Returns { group, setEnabled } so callers can toggle the rig and env together.
export function setupLighting(scene, renderer, { enabled = true } = {}) {
  const group = new Group();
  group.name = '__lighting';

  const key = new DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 6, 5);
  group.add(key);

  const fill = new DirectionalLight(0xb0c4de, 0.8);
  fill.position.set(-5, 2, -3);
  group.add(fill);

  const rim = new DirectionalLight(0xffffff, 1.0);
  rim.position.set(0, 3, -6);
  group.add(rim);

  group.add(new AmbientLight(0xffffff, 0.25));
  scene.add(group);

  applyEnvironment(renderer, scene, enabled);

  return {
    group,
    setEnabled(value) {
      group.visible = !!value;
      applyEnvironment(renderer, scene, value);
    },
  };
}
