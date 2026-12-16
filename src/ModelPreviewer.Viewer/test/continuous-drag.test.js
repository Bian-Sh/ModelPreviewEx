import { createContinuousDrag } from '../src/continuous-drag.js';

afterEach(() => vi.unstubAllGlobals());

function setup(hosted = true) {
  const frames = new Map();
  let frameId = 0;
  const window = Object.assign(new EventTarget(), {
    devicePixelRatio: 1.5,
    requestAnimationFrame(handler) { frames.set(++frameId, handler); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', new EventTarget());
  const host = hosted ? Object.assign(new EventTarget(), { postMessage: vi.fn() }) : null;
  const captures = new Set();
  const canvas = { hasPointerCapture: (id) => captures.has(id), setPointerCapture: (id) => captures.add(id),
    releasePointerCapture: (id) => captures.delete(id) };
  const drag = createContinuousDrag(canvas, host, 7);
  const onMove = vi.fn();
  const onEnd = vi.fn();
  const prefix = { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1 };
  return {
    drag, host, captures, onMove, onEnd,
    begin(wrap, pointerType = 'mouse') {
      drag.begin({ ...prefix, pointerType, clientX: 30, clientY: 20 }, onMove, onEnd, { ...prefix, clientX: 20, clientY: 20 }, wrap);
    },
    pointer(type, x, y) {
      window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { ...prefix, clientX: x, clientY: y }));
    },
    receive(type, values = {}) {
      host.dispatchEvent(new MessageEvent('message', { data: { type, request: 7, gesture: 1, dx: 9, dy: -3, ...values } }));
    },
    frame() {
      const pending = Array.from(frames.values());
      frames.clear();
      for (const handler of pending) handler();
    },
  };
}

test.each([[false, true, 'mouse'], [true, false, 'mouse'], [true, true, 'pen']])(
  '不启用原生回绕时按实际光标位移拖动 (%s, %s, %s)', (wrap, hosted, pointerType) => {
    const test = setup(hosted);
    test.begin(wrap, pointerType);
    test.pointer('pointermove', 50, -2);
    test.pointer('pointerup', 50, -2);
    expect(test.onMove.mock.calls).toEqual([[10, 0], [20, -22]]);
    expect(test.onEnd).toHaveBeenCalledOnce();
    expect(test.captures.size).toBe(0);
    if (test.host) expect(test.host.postMessage).not.toHaveBeenCalled();
    test.drag.dispose();
  },
);

test('宿主不认识回绕协议时，旋转环仍持续使用鼠标位移', () => {
  const test = setup();
  test.begin(true);
  test.pointer('pointermove', 37, 23);
  test.receive('preview-rotation-ready');
  test.pointer('pointermove', 44, 27);
  test.pointer('pointerup', 44, 27);
  expect(test.onMove.mock.calls).toEqual([[10, 0], [7, 3], [7, 4]]);
  expect(test.host.postMessage.mock.calls.map(([message]) => message.type)).toEqual(['preview-rotation-cursor-begin', 'preview-rotation-cursor-end']);
  expect(test.onEnd).toHaveBeenCalledOnce();
  test.receive('preview-rotation-cursor-ready');
  test.frame();
  expect(test.host.postMessage).toHaveBeenCalledTimes(2);
  test.drag.dispose();
});

test('宿主就绪后才接管旋转，忽略回绕跳量并按视口 DPI 应用原生增量', () => {
  const test = setup();
  test.begin(true);
  test.pointer('pointermove', 37, 23);
  test.receive('preview-rotation-cursor-ready', { gesture: 2 });
  test.receive('preview-rotation-cursor-delta');
  test.pointer('pointermove', 40, 19);
  test.receive('preview-rotation-cursor-ready');
  test.receive('preview-rotation-cursor-ready');
  test.frame();
  test.pointer('pointermove', 41, 19);
  test.pointer('pointermove', -1600, 1200);
  test.frame();
  test.receive('preview-rotation-cursor-delta', { request: 6 });
  test.receive('preview-rotation-cursor-delta', { gesture: 2 });
  test.receive('preview-rotation-cursor-delta');
  test.pointer('pointermove', -1601, 1200);
  test.pointer('pointerup', -1600, 1200);
  test.frame();
  test.receive('preview-rotation-cursor-delta');
  expect(test.onMove.mock.calls).toEqual([[10, 0], [7, 3], [3, -4], [6, -2]]);
  expect(test.host.postMessage.mock.calls.map(([message]) => message)).toEqual([
    { source: 'model-previewer', type: 'preview-rotation-cursor-begin', request: 7, gesture: 1 },
    { source: 'model-previewer', type: 'preview-rotation-cursor-move', request: 7, gesture: 1, dx: 1, dy: -1 },
    { source: 'model-previewer', type: 'preview-rotation-cursor-move', request: 7, gesture: 1, dx: 0, dy: 0 },
    { source: 'model-previewer', type: 'preview-rotation-cursor-end', request: 7, gesture: 1 },
  ]);
  expect(test.onEnd).toHaveBeenCalledOnce();
  test.drag.dispose();
});

test('宿主无法采样时恢复普通拖动，丢失捕获时结束', () => {
  const test = setup();
  test.begin(true);
  test.receive('preview-rotation-cursor-ready');
  test.receive('preview-rotation-cursor-unavailable');
  test.pointer('pointermove', 35, 19);
  test.pointer('lostpointercapture', 35, 19);
  test.frame();
  expect(test.onMove.mock.calls).toEqual([[10, 0], [5, -1]]);
  expect(test.onEnd).toHaveBeenCalledOnce();
  test.drag.dispose();
});
