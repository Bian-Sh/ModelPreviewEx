import { canvasPoint, meshCentroid, pickMeshPoint } from './mesh-pivot.js';
import { createTransformGizmo } from './transform-gizmo.js';

const DRAG_DISTANCE = 5;
const DOUBLE_CLICK_DELAY = 450;

export function createPivotHandle({ canvas, model, box, view, drag, scaleAxis, requestRender, onPivot }) {
  const gizmo = createTransformGizmo(canvas, view, scaleAxis);

  const abort = new AbortController();
  const { signal } = abort;
  const listen = (event, handler) => canvas.addEventListener(event, handler, { capture: true, signal });
  let gesture;
  let pending;
  let pendingTimer;
  let leftAlt = false;
  let rightAlt = false;
  const flyKeys = new Set();

  function highlight(part, selection) {
    const changed = gizmo.highlight(part, selection);
    if (part) { canvas.style.cursor = 'grab'; canvas.title = part.label; }
    else if (canvas.style.cursor === 'grab') { canvas.style.cursor = ''; canvas.title = ''; }
    if (changed) requestRender();
  }

  function commit(point, kind) {
    if (point && view.setPivot(point)) {
      highlight(null, null);
      onPivot(kind, point);
      requestRender();
    }
  }

  function clearPending() {
    clearTimeout(pendingTimer);
    pending = null;
  }

  function finishGesture() {
    if (gesture?.handle) onPivot(gesture.handle.kind === 'ring' ? `axis-${gesture.handle.index}` :
      `${gesture.handle.kind}-${gesture.handle.index}`, view.pivot);
    gizmo.endGrip();
    gesture = null;
    flyKeys.clear();
    view.endManual();
    requestRender();
  }

  function startDrag(event) {
    if (!gesture || gesture.dragging) return;
    const { start, mode, grip } = gesture;
    const wrap = mode === 'dolly' ? 'vertical' : gesture.handle?.kind === 'ring';
    gesture.dragging = true;
    drag.begin(event, (dx, dy) => {
      if (grip) grip(dx, dy);
      else if (mode === 'dolly') view.dollyPixels(dy);
      else if (mode === 'pan') view.panPixels(dx, dy);
      else if (mode === 'fly' && hasFlightDirection()) view.lookPixels(dx, dy);
      else view.orbitPixels(dx, dy, canvas.clientHeight);
      requestRender();
    }, finishGesture, start, start.isTrusted && event.isTrusted && wrap);
  }

  listen('pointerdown', (event) => {
    if (event.pointerType === 'touch' || event.button > 2 || gesture) return;
    canvas.focus({ preventScroll: true });
    const camera = view.renderCamera();
    const primary = event.button === 0 && !event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey;
    const hit = primary ? gizmo.pick(event, camera) : null;
    const handle = hit?.item;
    const zoom = event.altKey && (leftAlt || (!rightAlt && !event.getModifierState('AltGraph')));
    const mode = event.button === 2 ? (zoom ? 'dolly' : view.isOrthographic ? 'pan' : 'fly') :
      event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey ? 'pan' : 'orbit';
    gesture = { pointer: event.pointerId, start: event, handle, mode, primary, dragging: false };
    if (!primary || handle) clearPending();
    view.beginManual();
    if (handle) {
      highlight(handle, handle);
      gesture.grip = gizmo.grip(hit, camera);
    }
    if (event.button !== 0 || !primary) startDrag(event);
    else canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopImmediatePropagation();
  });

  listen('pointermove', (event) => {
    if (!gesture || gesture.pointer !== event.pointerId) {
      if (!event.buttons) highlight(gizmo.pick(event, view.renderCamera())?.item ?? null);
      return;
    }
    const start = gesture.start;
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > DRAG_DISTANCE) startDrag(event);
    event.stopImmediatePropagation();
  });

  listen('pointerup', (event) => {
    if (gesture?.pointer !== event.pointerId) return;
    const completed = gesture;
    finishGesture();
    event.stopImmediatePropagation();
    if (completed.handle || !completed.primary || completed.dragging ||
      Math.hypot(event.clientX - completed.start.clientX, event.clientY - completed.start.clientY) > DRAG_DISTANCE) return;
    const hit = pickMeshPoint(model, view.renderCamera(), canvasPoint(canvas, event));
    if (!hit) return;
    if (pending && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) < 8) {
      clearPending();
      commit(meshCentroid(model, box), 'centroid');
      return;
    }
    if (pending) commit(pending.point, 'surface');
    clearPending();
    pending = { point: hit, x: event.clientX, y: event.clientY };
    pendingTimer = setTimeout(() => { commit(hit, 'surface'); clearPending(); }, DOUBLE_CLICK_DELAY);
  });

  function cancel(event) {
    if (gesture?.pointer !== event.pointerId) return;
    if (!gesture.dragging) finishGesture();
  }
  listen('lostpointercapture', cancel);
  listen('pointercancel', cancel);
  listen('pointerleave', () => { if (!gesture) highlight(null); });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'AltLeft') leftAlt = true;
    if (event.code === 'AltRight') rightAlt = true;
    if (gesture?.mode !== 'fly' || !/^(Key[WASDQE]|ShiftLeft|ShiftRight)$/.test(event.code)) return;
    flyKeys.add(event.code);
    requestRender();
    event.preventDefault();
  }, { signal });
  window.addEventListener('keyup', (event) => {
    flyKeys.delete(event.code);
    if (event.code === 'AltRight') rightAlt = false;
    if (event.code === 'AltLeft') leftAlt = false;
    if (gesture?.mode === 'dolly' && (event.code === 'AltLeft' || !event.altKey)) drag.finish();
  }, { signal });
  window.addEventListener('blur', () => {
    leftAlt = rightAlt = false;
    if (gesture && !gesture.dragging) finishGesture();
  }, { signal });

  const held = (key) => Number(flyKeys.has(key));
  const flightAxes = () => [held('KeyD') - held('KeyA'), held('KeyE') - held('KeyQ'), held('KeyW') - held('KeyS')];
  const hasFlightDirection = () => flightAxes().some(Boolean);

  return {
    flight(delta) {
      const [horizontal, vertical, forward] = flightAxes();
      if (!(horizontal || vertical || forward)) return false;
      view.fly(horizontal, vertical, forward, delta, flyKeys.has('ShiftLeft') || flyKeys.has('ShiftRight'));
      return true;
    },
    get isNavigating() { return Boolean(gesture); },
    render: gizmo.render,
    setTool(tool) { drag.finish(); gizmo.setTool(tool); highlight(null, null); requestRender(); },
    toggle() { const visible = gizmo.toggle(); highlight(null, null); requestRender(); return visible; },
    reset() { clearPending(); highlight(null, null); },
    dispose() { abort.abort(); clearPending(); gizmo.dispose(); },
  };
}
