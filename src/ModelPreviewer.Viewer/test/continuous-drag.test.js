import { createContinuousDrag } from '../src/continuous-drag.js';

afterEach(() => vi.unstubAllGlobals());

function setup(hosted = true) {
  const window = Object.assign(new EventTarget(), { devicePixelRatio: 1.5 });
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

test('旋转环忽略回绕跳量，按视口 DPI 应用原生增量，松开即停止', () => {
  const test = setup();
  test.begin(true);
  test.pointer('pointermove', -1600, 1200);
  test.receive('preview-rotation-delta', { request: 6 });
  test.receive('preview-rotation-delta', { gesture: 2 });
  test.receive('preview-rotation-delta');
  test.pointer('pointerup', -1600, 1200);
  test.receive('preview-rotation-delta');
  expect(test.onMove.mock.calls).toEqual([[10, 0], [6, -2]]);
  expect(test.host.postMessage.mock.calls.map(([message]) => message)).toEqual([
    { source: 'model-previewer', type: 'preview-rotation-start', request: 7, gesture: 1, dx: 10, dy: 0 },
    { source: 'model-previewer', type: 'preview-rotation-end', request: 7, gesture: 1 },
  ]);
  expect(test.onEnd).toHaveBeenCalledOnce();
  test.drag.dispose();
});

test('宿主无法采样时恢复普通拖动，丢失捕获时结束', () => {
  const test = setup();
  test.begin(true);
  test.receive('preview-rotation-unavailable');
  test.pointer('pointermove', 35, 19);
  test.pointer('lostpointercapture', 35, 19);
  expect(test.onMove.mock.calls).toEqual([[10, 0], [5, -1]]);
  expect(test.onEnd).toHaveBeenCalledOnce();
  test.drag.dispose();
});
