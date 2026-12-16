import {
  WebGLRenderer, Scene, PerspectiveCamera, Box3, Vector3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_PADDING } from './camera-framing.js';
import { createViewControls } from './view-controls.js';
import { bindPreviewToolbar } from './preview-toolbar.js';
import { createOrientationGizmo } from './orientation-gizmo.js';
import { createSceneEnvironment } from './scene-environment.js';
import { createAnimationPlayer, bindAnimationPreview } from './animation-preview.js';
import { createPivotHandle } from './pivot-handle.js';
import { canvasPoint, pickMeshFocus } from './mesh-pivot.js';
import { createPreviewScale } from './preview-scale.js';
import { createContinuousDrag } from './continuous-drag.js';
import { createFrameRateMeter } from './frame-rate.js';
import { bindRenderBackend } from './render-backend.js';
import { applyRenderMode, disposeModel } from './render-modes.js';
import { renderPixelRatio, usesSoftwareWebGL } from './render-resolution.js';
import { setupLighting } from './lighting.js';
import { loadModel } from './model-loader.js';
import { signalThumbnailReady } from './thumbnail.js';

const AUTO_ROTATE_FRAME_MS = 1000 / 30;
const SCALE_NOTICE_MS = 2200;

// Reports viewer events to the WebView2 host (chrome.webview), when running
// inside the shell. No-op in a plain browser. Used for diagnostics: the host
// logs model size / camera distance / load errors.
function reportToHost(type, data) {
  try {
    if (typeof window !== 'undefined' && window.chrome && window.chrome.webview) {
      window.chrome.webview.postMessage({ source: 'model-previewer', type, ...data });
      return true;
    }
  } catch (_) { /* ignore */ }
  return false;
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

function showError(container, message) {
  const el = container.querySelector('#error');
  el.textContent = message || '';
  el.style.display = message ? 'block' : 'none';
}

export function showViewerError(container, error, request, type = 'error') {
  const message = String(error?.message ?? error);
  window.__viewerStatus = 'error|' + message;
  container.querySelector('#loading').hidden = true;
  showError(container, `无法预览模型：${message}`);
  reportToHost(type, { message, request });
}

export async function startViewer({ canvas, container, params, hostBridge, forceSoftware = false,
  preferences = { padding: DEFAULT_PADDING, autoRotate: false } }) {
  window.__viewerStatus = 'viewer-starting';
  const isThumbnail = params.mode === 'thumbnail';
  const loading = container.querySelector('#loading');
  const still = container.querySelector('#preview-still');
  const scaleNotice = container.querySelector('#scale-notice');
  if (isThumbnail) loading.hidden = true;
  const renderer = new WebGLRenderer({
    canvas, antialias: true, preserveDrawingBuffer: true, alpha: isThumbnail, logarithmicDepthBuffer: !isThumbnail,
  });
  const gl = renderer.getContext();
  const adapterInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = adapterInfo ? gl.getParameter(adapterInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const software = !isThumbnail && (forceSoftware || usesSoftwareWebGL(adapter));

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

  const camera = new PerspectiveCamera(45, 1, 0.01, 5000);

  let lighting;
  try {
    lighting = setupLighting(scene, renderer, { enabled: true });
  } catch (error) {
    renderer.dispose();
    throw error;
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isThumbnail;
  controls.autoRotateSpeed = 0.5;
  controls.enabled = false;
  let view = null;
  let disposeToolbar = null;
  let gizmo = null;
  const { padding } = preferences;
  let autoRotate = preferences.autoRotate;
  let modelRoot = null;
  let previewScale = null;
  let scaleNoticeTimer = 0;
  let scaleNotified = false;
  let player = null;
  let timeline = null;
  let environment = null;
  let handle = null;
  let drag = null;
  let fps = null;
  let raf = 0;
  let readinessFrame = 0;
  let lastTime = 0;
  let redraw = false;
  let updating = false;
  let paneVisible = true;
  let lost = false;
  let loaded = false;
  let hasFrame = false;
  let activeRequest = 0;
  let activeLoad = null;
  let status;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let animateUntil = 0;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const backend = isThumbnail ? null : bindRenderBackend(container, {
    software, known: Boolean(adapterInfo && adapter), signal,
    switchTo: hostBridge ? (software) => report('preview-renderer-mode', { software }) : null,
  });

  function report(type, data = {}) {
    return reportToHost(type, { ...data, request: activeRequest });
  }

  function showPhase(phase, message) {
    if (isThumbnail) return;
    loading.textContent = message;
    report(phase);
  }

  function canRender() {
    return !signal.aborted && !isThumbnail && !lost && loaded && paneVisible && !document.hidden;
  }

  function queueFrame() {
    if (!raf && canRender()) raf = requestAnimationFrame(tick);
  }

  function requestRender() {
    redraw = true;
    queueFrame();
  }

  function clearScaleNotice() {
    if (!scaleNoticeTimer) return;
    clearTimeout(scaleNoticeTimer);
    scaleNoticeTimer = 0;
    scaleNotice.textContent = '';
  }

  function showScaleNotice() {
    if (scaleNotified) return;
    scaleNotified = true;
    scaleNotice.textContent = '仅预览，不改源文件';
    scaleNoticeTimer = setTimeout(clearScaleNotice, SCALE_NOTICE_MS);
  }

  function controlsChanged() {
    // 帧内的相机更新已经会绘制，不能再把自动旋转标记为手动重绘。
    if (!updating) requestRender();
  }

  function cancelFrames() {
    cancelAnimationFrame(raf);
    cancelAnimationFrame(readinessFrame);
    raf = readinessFrame = lastTime = 0;
    fps?.idle();
  }

  function visibilityChanged() {
    if (!paneVisible || document.hidden) {
      drag?.finish();
      cancelFrames();
    }
    else {
      resize();
      requestRender();
    }
  }

  function syncDrawingBuffer() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    const ratio = renderPixelRatio(window.devicePixelRatio, isThumbnail);
    const sizeChanged = w !== viewportWidth || h !== viewportHeight;
    if (!w || !h || (!sizeChanged && ratio === renderer.getPixelRatio())) return false;
    viewportWidth = w;
    viewportHeight = h;
    renderer.setDrawingBufferSize(w, h, ratio);
    if (camera.aspect !== w / h) {
      if (view) view.reframe(w / h);
      else {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    }
    return true;
  }
  function resize() {
    if (syncDrawingBuffer()) requestRender();
  }
  function watchPixelRatio() {
    // 跨屏幕时 CSS 尺寸可能不变，需单独监听设备像素比。
    window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      .addEventListener('change', watchPixelRatio, { once: true, signal });
    resize();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  if (isThumbnail) resize();
  else {
    window.addEventListener('resize', resize, { signal });
    watchPixelRatio();
  }

  window.__frames = 0;
  function tick(timestamp) {
    raf = 0;
    if (!canRender()) return;
    const rotatingOnly = controls.autoRotate && !redraw && !player?.playing && !view.isTransitioning && timestamp >= animateUntil;
    if (rotatingOnly && lastTime && timestamp - lastTime < AUTO_ROTATE_FRAME_MS - 0.5) {
      queueFrame();
      return;
    }
    const delta = lastTime ? Math.min((timestamp - lastTime) / 1000, 0.2) : 0;
    lastTime = timestamp;
    redraw = false;
    updating = true;
    try {
      if (renderer.getPixelRatio() !== (window.devicePixelRatio || 1)) syncDrawingBuffer();
      if (player?.playing) { player.update(delta); timeline.update(); }
      const flying = handle.flight(delta);
      view.update(timestamp, delta);
      const continuous = flying || player?.playing || controls.autoRotate || view.isTransitioning || timestamp < animateUntil;
      const lens = view.renderCamera();
      environment.update(controls.target, controls.getDistance());
      renderer.render(scene, lens);
      handle.render(renderer, lens);
      gizmo.render(renderer, lens);
      window.__frames++;
      hasFrame = true;
      if (!loading.hidden && !readinessFrame) {
        readinessFrame = requestAnimationFrame(() => {
          readinessFrame = 0;
          if (!canRender()) return;
          loading.hidden = true;
          if (!still.hidden) {
            still.hidden = true;
            still.width = still.height = 1;
          }
          window.__viewerStatus = status;
          report('preview-ready');
        });
      }
      fps.frame(timestamp, continuous);
      if (continuous) queueFrame();
      else lastTime = 0;
    } catch (error) {
      releaseModel();
      showViewerError(container, error, activeRequest, 'preview-renderer-error');
    } finally {
      updating = false;
    }
  }

  function releaseModel(preserveFrame = true) {
    clearScaleNotice();
    backend?.close();
    if (!isThumbnail && preserveFrame && hasFrame && still.hidden) {
      still.width = canvas.width;
      still.height = canvas.height;
      still.getContext('2d').drawImage(canvas, 0, 0);
      still.hidden = false;
    }
    hasFrame = false;
    loaded = false;
    activeLoad?.abort();
    activeLoad = null;
    cancelFrames();
    animateUntil = 0;
    redraw = false;
    disposeToolbar?.();
    timeline?.dispose();
    if (!preserveFrame || still.hidden) fps?.dispose();
    player?.dispose();
    drag?.dispose();
    handle?.dispose();
    gizmo?.dispose();
    view?.dispose();
    controls.autoRotate = false;
    controls.enabled = false;
    if (modelRoot) disposeModel(modelRoot);
    previewScale?.group.removeFromParent();
    previewScale = null;
    environment?.dispose();
    disposeToolbar = timeline = fps = player = drag = handle = gizmo = view = modelRoot = environment = null;
    container.querySelector('#toolbar').hidden = true;
    container.querySelector('#animation-preview').hidden = true;
  }

  function dispose() {
    if (signal.aborted) return;
    lifetime.abort();
    releaseModel(false);
    ro.disconnect();
    controls.removeEventListener('change', controlsChanged);
    controls.dispose();
    lighting.dispose();
    renderer.dispose();
    if (!lost) renderer.forceContextLoss();
  }

  controls.addEventListener('change', controlsChanged);
  if (!isThumbnail) document.addEventListener('visibilitychange', visibilityChanged, { signal });
  window.addEventListener('pagehide', dispose, { once: true, signal });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    drag?.finish();
    cancelFrames();
    showError(container, '3D 渲染暂时中断，正在等待恢复。');
    report('webgl-context-lost');
  }, { signal });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    if (!window.__viewerStatus.startsWith('error|')) showError(container, '');
    if (loaded && isThumbnail) renderer.render(scene, camera);
    if (!isThumbnail) report('webgl-context-restored');
    requestRender();
  }, { signal });

  async function openModel(url) {
    releaseModel();
    showError(container, '');
    const modelLoad = new AbortController();
    activeLoad = modelLoad;
    loading.hidden = isThumbnail;
    try {
      window.__viewerStatus = 'loading:' + url;
      showPhase('preview-reading', '正在读取模型文件…');
      const root = await loadModel(url, {
        signal: modelLoad.signal,
        onParse() { showPhase('preview-parsing', '正在解析模型与资源…'); },
      });
      if (modelLoad.signal.aborted) { disposeModel(root); return; }
      modelRoot = root;
      if (!isThumbnail) {
        window.__viewerStatus = 'preparing';
        showPhase('preview-preparing', '正在准备 3D 场景…');
      }
      const box = new Box3().setFromObject(modelRoot);
      if (box.isEmpty() || ![...box.min, ...box.max].every(Number.isFinite)) throw new Error('模型没有可预览的几何。');
      const boxSize = new Vector3();
      box.getSize(boxSize);
      view = createViewControls(camera, controls, box, isThumbnail ? DEFAULT_PADDING : padding);
      const distance = controls.getDistance();
      const animations = modelRoot.userData.__animations ?? [];
      const vertices = countVertices(modelRoot);
      status = 'loaded|size=' + boxSize.toArray().map((dimension) => dimension.toPrecision(4)).join(',') +
        '|dist=' + distance.toPrecision(4) + '|verts=' + vertices + '|animations=' + animations.length;
      report('loaded', { size: boxSize.toArray(), distance, vertices, animations: animations.length });
      if (isThumbnail) {
        scene.add(modelRoot);
        if (!lost) {
          renderer.render(scene, camera);
          signalThumbnailReady();
        }
        window.__viewerStatus = status;
      } else {
        previewScale = createPreviewScale(modelRoot, box);
        scene.add(previewScale.group);
        bindModelView(box, animations, modelLoad.signal);
        window.__viewerStatus = 'rendering';
        showPhase('preview-rendering', '正在渲染首帧…');
      }
      loaded = true;
      requestRender();
    } catch (err) {
      if (modelLoad.signal.aborted) return;
      if (isThumbnail) dispose();
      else releaseModel();
      showViewerError(container, err, activeRequest);
    }
  }

  function bindModelView(box, animations, modelSignal) {
    controls.enabled = true;
    fps = createFrameRateMeter(container.querySelector('#viewport-fps'));
    view.setAutoRotate(autoRotate);
    environment = createSceneEnvironment(scene, box);
    gizmo = createOrientationGizmo({ canvas, container, view, onChange: requestRender });
    drag = createContinuousDrag(canvas, hostBridge, activeRequest);
    handle = createPivotHandle({
      canvas, model: modelRoot, box, view, drag, requestRender,
      scaleAxis(index, pixels) {
        if (!previewScale.alongAxis(index, pixels, view.pivot)) return;
        view.updateBounds();
        showScaleNotice();
      },
      onPivot(kind, point) { report('pivot', { kind, point: point.toArray() }); },
    });
    if (animations.length) {
      player = createAnimationPlayer(modelRoot, animations);
      timeline = bindAnimationPreview(container, animations, player, requestRender);
    }
    function resetView() {
      handle.reset();
      previewScale.reset();
      view.updateBounds();
      view.reset();
      requestRender();
    }
    function wakeForDamping() {
      animateUntil = performance.now() + 560;
      requestRender();
    }
    let pointer;
    const input = { signal: modelSignal };
    function trackPointer(event) {
      pointer = event;
      if (event.buttons) wakeForDamping();
    }
    canvas.addEventListener('pointerenter', trackPointer, input);
    canvas.addEventListener('pointermove', trackPointer, input);
    canvas.addEventListener('pointerleave', () => { pointer = null; }, input);
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (handle.isNavigating) return;
      view.zoomWheel(event.deltaY, event.deltaMode);
      requestRender();
    }, { ...input, capture: true, passive: false });
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyF' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || handle.isNavigating) return;
      const onCanvas = pointer && document.elementFromPoint(pointer.clientX, pointer.clientY) === canvas;
      if (event.target !== canvas && !(onCanvas && (event.target === document.body || event.target.closest?.('#toolbar')))) return;
      event.preventDefault();
      handle.reset();
      const hit = onCanvas && pickMeshFocus(modelRoot, view.renderCamera(), canvasPoint(canvas, pointer), box);
      if (hit) view.focus(hit.point, hit.bounds);
      else view.focus();
      report('pivot', { kind: hit ? hit.bounds ? 'focus-object' : 'focus-point' : 'focus-scene', point: view.pivot.toArray() });
      requestRender();
    }, input);
    const save = () => report('settings', { padding, autoRotate });
    disposeToolbar = bindPreviewToolbar(container, {
      autoRotate,
      light: lighting.group.visible,
      onReset: resetView,
      onAutoRotate() { autoRotate = !autoRotate; view.setAutoRotate(autoRotate); requestRender(); save(); return autoRotate; },
      onRenderMode(mode) { applyRenderMode(modelRoot, mode); requestRender(); },
      onToggleSky() { const visible = environment.toggleSky(); requestRender(); return visible; },
      onToggleGrid() { const visible = environment.toggleGrid(); requestRender(); return visible; },
      onToggleHandles: handle.toggle,
      onTool: handle.setTool,
      canSelectTool: () => !handle.isNavigating,
      onToggleLight() {
        lighting.setEnabled(!lighting.group.visible);
        requestRender();
        return lighting.group.visible;
      },
    });
  }

  if (hostBridge && !isThumbnail) {
    function receive(event) {
      const message = event.data;
      if (message?.type === 'preview-renderer-mode-unchanged') { backend.reset(); return; }
      if (message?.type === 'preview-visibility' && typeof message.visible === 'boolean') {
        if (paneVisible !== message.visible) {
          paneVisible = message.visible;
          visibilityChanged();
        }
        return;
      }
      if (!Number.isSafeInteger(message?.request) || message.request <= activeRequest) return;
      if (message.type !== 'preview-clear' && !(message.type === 'preview-open' && typeof message.model === 'string')) return;
      activeRequest = message.request;
      if (message.type === 'preview-open') void openModel(message.model);
      else {
        releaseModel();
        showError(container, '');
        loading.hidden = true;
        window.__viewerStatus = 'idle';
      }
    }
    hostBridge.addEventListener('message', receive);
    signal.addEventListener('abort', () => hostBridge.removeEventListener('message', receive), { once: true });
    reportToHost('preview-runtime-ready', { renderer: crypto.randomUUID(), adapter, software });
  } else if (params.model) await openModel(params.model);
  else {
    window.__viewerStatus = 'no-model';
    loading.hidden = true;
    dispose();
  }
  return { renderer, scene, camera, controls, dispose };
}
