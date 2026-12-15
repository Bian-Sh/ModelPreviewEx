const SOFTWARE_PIXEL_BUDGET = 144000;

export function renderPixelRatio(width, height, devicePixelRatio, software, moving) {
  const native = Math.min(devicePixelRatio || 1, 2);
  return software && moving ? Math.min(native, Math.sqrt(SOFTWARE_PIXEL_BUDGET / Math.max(1, width * height))) : native;
}

export function usesSoftwareWebGL(rendererName) {
  return /basic render driver|swiftshader|llvmpipe|softpipe|software rasterizer|\bwarp\b/i.test(rendererName);
}
