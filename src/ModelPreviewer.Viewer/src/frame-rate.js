export function createFrameRateMeter(output) {
  let frames = 0;
  let sample = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const text = `${Math.round(frames * 1000 / Math.max(1, now - sample))} FPS`;
    if (output.textContent !== text) output.textContent = text;
    sample = now;
    frames = 0;
  }, 600);
  output.hidden = false;
  return {
    frame() { frames++; },
    dispose() { clearInterval(timer); output.hidden = true; },
  };
}
