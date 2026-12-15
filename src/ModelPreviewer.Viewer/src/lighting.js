import { DirectionalLight, AmbientLight, Group, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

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

  let environment;
  function setEnabled(value) {
    group.visible = !!value;
    if (value && !environment) {
      const pmrem = new PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      try {
        environment = pmrem.fromScene(room, 0.04);
      } finally {
        room.dispose();
        pmrem.dispose();
      }
    }
    scene.environment = value ? environment.texture : null;
  }
  setEnabled(enabled);
  return { group, setEnabled, dispose() {
    scene.environment = null;
    environment?.dispose();
    group.removeFromParent();
  } };
}
