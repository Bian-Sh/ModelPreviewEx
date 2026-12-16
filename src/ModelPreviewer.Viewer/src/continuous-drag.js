export function createContinuousDrag(canvas, host, request) {
  const abort = new AbortController();
  const { signal } = abort;
  let active;
  let nextGesture = 0;

  function send(type, gesture, motion) {
    if (!host) return false;
    try {
      host.postMessage({ source: 'model-previewer', type, request, gesture, ...motion });
      return true;
    } catch { return false; }
  }

  function clearWrap(drag) {
    const wrap = drag.wrap;
    if (wrap?.frame) window.cancelAnimationFrame(wrap.frame);
    drag.wrap = null;
    return wrap;
  }

  function sample(drag, dx = 0, dy = 0) {
    const wrap = drag.wrap;
    if (wrap.frame) return;
    wrap.frame = window.requestAnimationFrame(() => {
      wrap.frame = 0;
      if (!send('preview-rotation-cursor-move', wrap.gesture, { dx, dy })) clearWrap(drag);
    });
  }

  function receive({ data }) {
    const wrap = active?.wrap;
    if (!wrap || data?.request !== request || data.gesture !== wrap.gesture) return;
    if (data.type === 'preview-rotation-cursor-ready' && !wrap.native) {
      wrap.native = true;
      sample(active, Math.sign(wrap.dx), Math.sign(wrap.dy));
    } else if (data.type === 'preview-rotation-cursor-unavailable') clearWrap(active);
    else if (wrap.native && data.type === 'preview-rotation-cursor-delta' && Number.isFinite(data.dx) && Number.isFinite(data.dy)) {
      const ratio = window.devicePixelRatio || 1;
      active.move(data.dx / ratio, data.dy / ratio);
    }
  }

  host?.addEventListener('message', receive);

  function finish() {
    const previous = active;
    if (!previous) return;
    active = null;
    const wrap = clearWrap(previous);
    if (wrap) send('preview-rotation-cursor-end', wrap.gesture);
    if (canvas.hasPointerCapture(previous.pointer)) canvas.releasePointerCapture(previous.pointer);
    previous.end();
  }

  function move(event) {
    const drag = active;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!(event.buttons & drag.buttonMask)) { finish(); return; }
    const dx = event.clientX - drag.clientX;
    const dy = event.clientY - drag.clientY;
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;
    // 浏览器持有指针和按键状态；原生端只在每帧的捕获事件到来时采样。
    if (drag.wrap?.native) sample(drag);
    else if (dx || dy) {
      if (drag.wrap) Object.assign(drag.wrap, { dx, dy });
      drag.move(dx, dy);
    }
    event.stopImmediatePropagation();
    event.preventDefault();
  }

  window.addEventListener('pointermove', move, { capture: true, signal });
  for (const type of ['pointerup', 'pointercancel', 'mouseup']) window.addEventListener(type, (event) => {
    if (!active || (type === 'mouseup' ? event.button !== active.button : event.pointerId !== active.pointer)) return;
    finish();
  }, { capture: true, signal });
  window.addEventListener('pointerdown', finish, { capture: true, signal });
  window.addEventListener('lostpointercapture', (event) => {
    if (active?.pointer === event.pointerId) finish();
  }, { capture: true, signal });
  window.addEventListener('blur', finish, { signal });
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') finish(); }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, { signal });

  return {
    begin(event, onMove, end, start = event, wrap = false) {
      finish();
      active = {
        pointer: event.pointerId, button: start.button, buttonMask: [1, 4, 2][start.button],
        clientX: event.clientX, clientY: event.clientY, move: onMove, end, wrap: null,
      };
      canvas.setPointerCapture(event.pointerId);
      const dx = event.clientX - start.clientX;
      const dy = event.clientY - start.clientY;
      if (wrap && event.pointerType === 'mouse') {
        const gesture = ++nextGesture;
        // 旧宿主不会响应探测；收到确认前继续使用普通指针位移。
        const type = wrap === 'vertical' ? 'preview-dolly-cursor-begin' : 'preview-rotation-cursor-begin';
        if (send(type, gesture)) active.wrap = { gesture, dx, dy, native: false, frame: 0 };
      }
      if (dx || dy) onMove(dx, dy);
    },
    finish,
    dispose() { finish(); abort.abort(); host?.removeEventListener('message', receive); },
  };
}
