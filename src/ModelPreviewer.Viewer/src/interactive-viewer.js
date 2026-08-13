import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Box3, Vector3,
  AnimationMixer, Clock,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeFraming } from './camera-framing.js';
import { applyRenderMode } from './render-modes.js';
import { setupLighting } from './lighting.js';
import { loadModel } from './model-loader.js';
import { signalThumbnailReady } from './thumbnail.js';

// Reports viewer events to the WebView2 host (chrome.webview), when running
// inside the shell. No-op in a plain browser. Used for diagnostics: the host
// logs model size / camera distance / load errors.
function reportToHost(type, data) {
  try {
    if (typeof window !== 'undefined' && window.chrome && window.chrome.webview) {
      window.chrome.webview.postMessage({ source: 'model-previewer', type, ...data });
    }
  } catch (_) { /* ignore */ }
}

function countVertices(root) {
  let v = 0;
  root.traverse((o) => {
    if (o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
      v += o.geometry.attributes.position.count;
    }
  });
  return v;
}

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
  window.__viewerStatus = 'viewer-starting';
  const isThumbnail = params.mode === 'thumbnail';
  const renderer = new WebGLRenderer({
    canvas, antialias: true, preserveDrawingBuffer: true, alpha: isThumbnail,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  if (isThumbnail)
  {
    // Transparent background so the captured PNG keeps alpha=0 around the model.
    renderer.setClearColor(0x000000, 0);
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const app = document.getElementById('app');
    if (app) app.style.background = 'transparent';
  }
  else
  {
    scene.background = new Color(0x222222);
  }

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
  window.__frames = 0;
  let mixer = null;
  const clock = new Clock();
  const tick = () => {
    window.__frames++;
    if (mixer) mixer.update(clock.getDelta());
    controls.update();
    renderer.render(scene, camera);
    if (params.mode === 'interactive') raf = requestAnimationFrame(tick);
  };

  let modelRoot = null;
  if (params.model) {
    try {
      window.__viewerStatus = 'loading:' + params.model;
      modelRoot = await loadModel(params.model);
      scene.add(modelRoot);
      const box = new Box3().setFromObject(modelRoot);
      const boxSize = new Vector3();
      box.getSize(boxSize);
      const frame = computeFraming(box, { fovDegrees: camera.fov, aspect: camera.aspect });
      // Adaptive near/far so any model scale fits the depth frustum. A fixed far
      // plane (e.g. 5000) clips large models and makes them invisible.
      camera.near = Math.max(frame.distance / 1000, 1e-4);
      camera.far = frame.distance * 100;
      camera.position.copy(frame.position);
      controls.target.copy(frame.target);
      camera.lookAt(frame.target);
      camera.updateProjectionMatrix();
      controls.update();
      const animations = modelRoot.userData.__animations || [];
      if (animations.length > 0 && !isThumbnail) {
        mixer = new AnimationMixer(modelRoot);
        mixer.clipAction(animations[0]).play();
      }
      window.__viewerStatus = 'loaded|size=' + boxSize.x.toFixed(2) + ',' + boxSize.y.toFixed(2) + ',' + boxSize.z.toFixed(2) + '|dist=' + frame.distance.toFixed(2) + '|verts=' + countVertices(modelRoot);
      reportToHost('loaded', {
        size: [boxSize.x, boxSize.y, boxSize.z],
        distance: frame.distance,
        vertices: countVertices(modelRoot),
      });
    } catch (err) {
      window.__viewerStatus = 'error|' + (err.message || err);
      showError(container, `Не удалось загрузить модель: ${err.message || err}`);
      reportToHost('error', { message: String(err.message || err) });
    }
  } else {
    window.__viewerStatus = 'no-model';
    reportToHost('info', { message: 'no model param' });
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
