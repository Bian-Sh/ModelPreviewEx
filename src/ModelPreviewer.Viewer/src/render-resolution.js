export function renderPixelRatio(devicePixelRatio, thumbnail = false) {
  const native = devicePixelRatio || 1;
  return thumbnail ? Math.min(native, 2) : native;
}

export function usesSoftwareWebGL(rendererName) {
  return /basic render driver|swiftshader|llvmpipe|softpipe|software rasterizer|\bwarp\b/i.test(rendererName);
}
