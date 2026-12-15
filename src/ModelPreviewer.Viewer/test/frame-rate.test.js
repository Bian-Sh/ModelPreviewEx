import { vi } from 'vitest';
import { createFrameRateMeter } from '../src/frame-rate.js';

function createStatus() {
  const count = { textContent: '' };
  const output = { hidden: true, querySelector: () => count };
  return { meter: createFrameRateMeter(output), count, output };
}

test('停止绘制、等待首个采样和极低帧率显示不同状态', () => {
  vi.useFakeTimers();
  const { meter, count, output } = createStatus();
  try {
    expect(output.hidden).toBe(false);
    expect(count.textContent).toBe('渲染暂停');
    meter.frame(0, true);
    expect(count.textContent).toBe('-- FPS');
    vi.advanceTimersByTime(2250);
    expect(count.textContent).toBe('-- FPS');
    meter.frame(2250, true);
    expect(count.textContent).toBe('<1 FPS');
    meter.frame(2300, false);
    expect(count.textContent).toBe('<1 FPS');
    vi.advanceTimersByTime(600);
    expect(count.textContent).toBe('渲染暂停');
  } finally { meter.dispose(); vi.useRealTimers(); }
  expect(output.hidden).toBe(true);
});

test('恢复播放后重新计帧，不含停止绘制的时间', () => {
  vi.useFakeTimers();
  const { meter, count } = createStatus();
  try {
    for (let timestamp = 0; timestamp <= 600; timestamp += 100) meter.frame(timestamp, true);
    expect(count.textContent).toBe('10 FPS');
    meter.frame(620, false);
    vi.advanceTimersByTime(600);
    for (let timestamp = 2000; timestamp <= 2600; timestamp += 50) meter.frame(timestamp, true);
    expect(count.textContent).toBe('20 FPS');
  } finally { meter.dispose(); vi.useRealTimers(); }
});

test('手柄触发的按需绘制也计入帧率，停手后才显示暂停', () => {
  vi.useFakeTimers();
  const { meter, count } = createStatus();
  try {
    meter.frame(0, false);
    expect(count.textContent).toBe('-- FPS');
    vi.advanceTimersByTime(40);
    meter.frame(40, false);
    expect(count.textContent).toBe('25 FPS');
    vi.advanceTimersByTime(599);
    expect(count.textContent).toBe('25 FPS');
    vi.advanceTimersByTime(1);
    expect(count.textContent).toBe('渲染暂停');

    meter.frame(800, false);
    meter.idle();
    expect(count.textContent).toBe('渲染暂停');
    expect(vi.getTimerCount()).toBe(0);
  } finally { meter.dispose(); vi.useRealTimers(); }
});
