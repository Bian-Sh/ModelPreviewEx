export function createFrameRateMeter(output, software) {
  const count = output.querySelector('#viewport-frame-count');
  output.querySelector('#viewport-render-backend').hidden = !software;
  let sample = null;
  let frames = 0;
  function show(text) {
    if (count.textContent !== text) count.textContent = text;
  }
  function idle() {
    sample = null;
    frames = 0;
    show('静止');
  }
  idle();
  output.hidden = false;
  return {
    frame(timestamp, continuous) {
      if (!continuous) { idle(); return; }
      if (sample === null) {
        sample = timestamp;
        show('计帧中');
        return;
      }
      frames++;
      const elapsed = timestamp - sample;
      if (elapsed >= 600) {
        show(`${Math.round(frames * 1000 / elapsed)} FPS`);
        sample = timestamp;
        frames = 0;
      }
    },
    idle,
    dispose() { output.hidden = true; },
  };
}
