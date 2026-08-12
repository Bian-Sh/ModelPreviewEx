import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Box3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeFraming } from './camera-framing.js';
import { applyRenderMode } from './render-modes.js';
import { setupLighting } from './lighting.js';
import { loadModel } from './model-loader.js';
import { signalThumbnailReady } from './thumbnail.js';

function buildToolbar(container, { onRenderMode, onToggleLight }) {
  const toolbar = container.querySelector('#toolbar');
  toolbar.innerHTML = '';
  for (const mode of ['textured', 'solid', 'wireframe', 'normals']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = mode;
    btn.addEventListener('click', () => onRenderMode(mode));
    toolbar.appendChild(btn);
  }
  const lightBtn = document.createElement('button');
  lightBtn.type = 'button';
  lightBtn.textContent = 'toggle light';
  lightBtn.addEventListener('click', () => onToggleLight());
  toolbar.appendChild(lightBtn);
}

function showError(container, message) {
  const el = container.querySelector('#error');
  el.textContent = message || '';
  el.style.display = message ? 'block' : 'none';
}

// Boots the renderer/scene/camera, loads the model, and either renders a single
// frame (thumbnail mode) or runs an interactive loop with a toolbar.
export async function startViewer({ canvas, container, params }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  scene.background = new Color(0x222222);

  const camera = new PerspectiveCamera(45, 1, 0.01, 5000);

  const lighting = setupLighting(scene, renderer, { enabled: true });

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0;
  const tick = () => {
    controls.update();
    renderer.render(scene, camera);
    if (params.mode === 'interactive') raf = requestAnimationFrame(tick);
  };

  let modelRoot = null;
  if (params.model) {
    try {
      modelRoot = await loadModel(params.model);
      scene.add(modelRoot);
      const box = new Box3().setFromObject(modelRoot);
      const frame = computeFraming(box, { fovDegrees: camera.fov, aspect: camera.aspect });
      camera.position.copy(frame.position);
      controls.target.copy(frame.target);
      camera.lookAt(frame.target);
      controls.update();
    } catch (err) {
      showError(container, `Не удалось загрузить модель: ${err.message || err}`);
    }
  }

  if (params.mode === 'thumbnail') {
    renderer.render(scene, camera);
    signalThumbnailReady();
  } else {
    buildToolbar(container, {
      onRenderMode: (m) => { if (modelRoot) { applyRenderMode(modelRoot, m); } },
      onToggleLight: () => lighting.setEnabled(!lighting.group.visible),
    });
    tick();
  }

  return {
    renderer, scene, camera, controls,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); },
  };
}
