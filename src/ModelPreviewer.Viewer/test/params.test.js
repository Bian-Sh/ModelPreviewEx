import { parseViewerParams } from '../src/params.js';

test('parses interactive mode, model and size', () => {
  const p = parseViewerParams('?mode=interactive&model=foo.gltf&size=512');
  expect(p).toEqual({ mode: 'interactive', model: 'foo.gltf', size: 512 });
});

test('defaults to thumbnail mode, null model, size 256', () => {
  expect(parseViewerParams('')).toEqual({ mode: 'thumbnail', model: null, size: 256 });
});

test('rejects unknown mode, clamps oversized size', () => {
  const p = parseViewerParams('?mode=bogus&size=99999');
  expect(p.mode).toBe('thumbnail');
  expect(p.size).toBe(1024);
});

test('falls back to default size on non-numeric size', () => {
  expect(parseViewerParams('?size=abc').size).toBe(256);
});

test('clamps undersized size', () => {
  expect(parseViewerParams('?size=2').size).toBe(16);
});
