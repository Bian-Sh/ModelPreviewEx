export function wrapCoordinate(position, delta, extent) {
  if (extent <= 0) return 0;
  return ((position + delta) % extent + extent) % extent;
}

export function createContinuousDrag(canvas, cursor) {
  const abort = new AbortController();
  const { signal } = abort;
  let active;
  let locking;

  function finish() {
    const previous = active;
    if (!previous) return;
    active = null;
    cursor.hidden = true;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    if (previous.target.hasPointerCapture(previous.pointer)) previous.target.releasePointerCapture(previous.pointer);
    previous.end();
  }

  function draw(drag, dx, dy) {
    drag.x = wrapCoordinate(drag.x, dx, canvas.clientWidth);
    drag.y = wrapCoordinate(drag.y, dy, canvas.clientHeight);
    cursor.style.transform = `translate(${drag.x}px, ${drag.y}px)`;
    cursor.hidden = false;
  }

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      const owner = locking;
      locking = null;
      if (active && active === owner) { active.locked = true; draw(active, 0, 0); }
      else document.exitPointerLock();
    } else if (active?.locked) finish();
  }, { signal });
  document.addEventListener('pointerlockerror', () => { locking = null; }, { signal });

  function move(event) {
    const drag = active;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!(event.buttons & drag.buttonMask)) { finish(); return; }
    const locked = document.pointerLockElement === canvas;
    const dx = locked ? event.movementX : event.clientX - drag.clientX;
    const dy = locked ? event.movementY : event.clientY - drag.clientY;
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (locked) draw(drag, dx, dy);
    if (dx || dy) drag.move(dx, dy);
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
    if (active?.pointer === event.pointerId && !active.locked && locking !== active) finish();
  }, { capture: true, signal });
  window.addEventListener('blur', finish, { signal });
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') finish(); }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); }, { signal });

  return {
    begin(event, onMove, end, start = event) {
      finish();
      const bounds = canvas.getBoundingClientRect();
      const target = event.target;
      active = {
        pointer: event.pointerId, button: start.button, buttonMask: [1, 4, 2][start.button], target,
        clientX: event.clientX, clientY: event.clientY,
        x: event.clientX - bounds.left, y: event.clientY - bounds.top, move: onMove, end,
      };
      target.setPointerCapture(event.pointerId);
      if (event.pointerType === 'mouse' && !locking && !document.pointerLockElement) {
        const owner = active;
        locking = owner;
        try {
          canvas.requestPointerLock()?.catch(() => { if (locking === owner) locking = null; });
        } catch { locking = null; }
      }
      const dx = event.clientX - start.clientX;
      const dy = event.clientY - start.clientY;
      if (dx || dy) onMove(dx, dy);
    },
    finish,
    dispose() { finish(); abort.abort(); },
  };
}
