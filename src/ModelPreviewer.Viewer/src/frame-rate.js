const SAMPLE_MS = 600;

export function createFrameRateMeter(output) {
  const count = output.querySelector('#viewport-frame-count');
  let sample = null;
  let frames = 0;
  let measured = false;
  let idleTimer;
  function show(text) {
    if (count.textContent !== text) count.textContent = text;
  }
  function idle() {
    clearTimeout(idleTimer);
    idleTimer = undefined;
    sample = null;
    frames = 0;
    measured = false;
    show('渲染暂停');
  }
  idle();
  output.hidden = false;
  return {
    frame(timestamp, continuous) {
      // 调度方式只影响何时判定停帧，按需绘出的帧也参与采样。
      clearTimeout(idleTimer);
      idleTimer = continuous ? undefined : setTimeout(idle, SAMPLE_MS);
      if (sample === null) {
        sample = timestamp;
        show('-- FPS');
        return;
      }
      frames++;
      const elapsed = timestamp - sample;
      if (elapsed > 0 && (!measured || elapsed >= SAMPLE_MS)) {
        const fps = frames * 1000 / elapsed;
        show(fps < 1 ? '<1 FPS' : `${Math.round(fps)} FPS`);
        sample = timestamp;
        frames = 0;
        measured = true;
      }
    },
    idle,
    dispose() { clearTimeout(idleTimer); output.hidden = true; },
  };
}
