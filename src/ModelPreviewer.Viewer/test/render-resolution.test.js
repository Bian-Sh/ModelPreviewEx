import { renderPixelRatio, usesSoftwareWebGL } from '../src/render-resolution.js';

test('交互画布按窗口设备像素绘制，缩略图沿用原有上限', () => {
  expect(renderPixelRatio(1)).toBe(1);
  expect(renderPixelRatio(2.5)).toBe(2.5);
  expect(renderPixelRatio(2.5, true)).toBe(2);
});

test('识别 WebView2 软件适配器，但不把真实显卡当成软件', () => {
  expect(usesSoftwareWebGL('ANGLE (Microsoft, Microsoft Basic Render Driver, D3D11)')).toBe(true);
  expect(usesSoftwareWebGL('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)')).toBe(true);
  expect(usesSoftwareWebGL('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 SUPER, D3D11)')).toBe(false);
  expect(usesSoftwareWebGL('')).toBe(false);
});
