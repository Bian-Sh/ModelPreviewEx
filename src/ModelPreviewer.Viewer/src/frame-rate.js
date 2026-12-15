export function createFrameRateMeter(output) {
  const count = output.querySelector('#viewport-frame-count');
  let sample = null;
  let frames = 0;
  function show(text) {
    if (count.textContent !== text) count.textContent = text;
  }
  function idle() {
    sample = null;
    frames = 0;
    show('渲染暂停');
  }
  idle();
  output.hidden = false;
  return {
    frame(timestamp, continuous) {
      if (!continuous) { idle(); return; }
      if (sample === null) {
        sample = timestamp;
        show('-- FPS');
        return;
      }
      frames++;
      const elapsed = timestamp - sample;
      if (elapsed >= 600) {
        const fps = frames * 1000 / elapsed;
        show(fps < 1 ? '<1 FPS' : `${Math.round(fps)} FPS`);
        sample = timestamp;
        frames = 0;
      }
    },
    idle,
    dispose() { output.hidden = true; },
  };
}
