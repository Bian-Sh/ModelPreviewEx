import { createFrameRateMeter } from '../src/frame-rate.js';

function createStatus(software) {
  const count = { textContent: '' };
  const backend = { hidden: true };
  const output = { hidden: true, querySelector: (selector) => selector === '#viewport-frame-count' ? count : backend };
  return { meter: createFrameRateMeter(output, software), count, backend, output };
}

test('软件渲染即使帧率很低也继续显示原因，停下后区分静止', () => {
  const { meter, count, backend, output } = createStatus(true);
  try {
    expect(output.hidden).toBe(false);
    expect(backend.hidden).toBe(false);
    expect(count.textContent).toBe('静止');
    meter.frame(0, true);
    meter.frame(800, true);
    expect(count.textContent).toBe('1 FPS');
    meter.frame(900, false);
    expect(count.textContent).toBe('静止');
    expect(backend.hidden).toBe(false);
  } finally { meter.dispose(); }
  expect(output.hidden).toBe(true);
});

test('硬件或未知后端不被标为软件，恢复播放后重新计帧', () => {
  const { meter, count, backend } = createStatus(false);
  try {
    expect(backend.hidden).toBe(true);
    for (let timestamp = 0; timestamp <= 600; timestamp += 100) meter.frame(timestamp, true);
    expect(count.textContent).toBe('10 FPS');
    meter.frame(620, false);
    for (let timestamp = 2000; timestamp <= 2600; timestamp += 50) meter.frame(timestamp, true);
    expect(count.textContent).toBe('20 FPS');
  } finally { meter.dispose(); }
});
