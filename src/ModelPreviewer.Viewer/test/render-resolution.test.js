import { renderPixelRatio, usesSoftwareWebGL } from '../src/render-resolution.js';

test('软件渲染只在运动时限制内部像素量', () => {
  expect(renderPixelRatio(591, 677, 1, true, false)).toBe(1);
  expect(renderPixelRatio(591, 677, 1, true, true)).toBeCloseTo(0.6, 2);
  expect(renderPixelRatio(591, 677, 2.5, false, true)).toBe(2);
});

test('窄窗不必降低标准 DPI，超大软件画布仍受像素预算限制', () => {
  expect(renderPixelRatio(172, 480, 1, true, true)).toBe(1);
  const ratio = renderPixelRatio(1800, 1000, 2, true, true);
  expect(ratio ** 2 * 1800 * 1000).toBeCloseTo(144000);
});

test('识别 WebView2 软件适配器，但不把真实显卡当成软件', () => {
  expect(usesSoftwareWebGL('ANGLE (Microsoft, Microsoft Basic Render Driver, D3D11)')).toBe(true);
  expect(usesSoftwareWebGL('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)')).toBe(true);
  expect(usesSoftwareWebGL('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 SUPER, D3D11)')).toBe(false);
  expect(usesSoftwareWebGL('')).toBe(false);
});
