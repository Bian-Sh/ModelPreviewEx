import { modelResourceScope } from '../src/model-resources.js';

const scope = modelResourceScope('https://model.local/ship/ship%20%231.gltf', 'https://viewer.app/index.html');

test('keeps the escaped selection and resolves nested model assets', () => {
  expect(scope.url).toBe('https://model.local/ship/ship%20%231.gltf');
  expect(scope.resolve('materials\\paint.mtl')).toBe('https://model.local/ship/materials/paint.mtl');
  expect(scope.resolve('materials/../textures/paint #2.png')).toBe('https://model.local/ship/textures/paint%20%232.png');
  expect(scope.resolve('data:application/octet-stream;base64,AAAA')).toBe('data:application/octet-stream;base64,AAAA');
  expect(scope.resolve('blob:https://viewer.app/abc')).toBe('blob:https://viewer.app/abc');
});

test.each(['../paint.png', 'https://other.example/paint.png', '//other.example/paint.png', 'file:///C:/paint.png',
  '%2e%2e/paint.png', 'textures%2fpaint.png', 'paint.png:another-stream', 'blob:https://other.example/abc',
  'data:text/html,ignored', 'https://model.local/ship-copy/paint.png', 'https://model.local:444/ship/x.png', 'textures../paint.png'])('rejects a URL outside the resource contract: %s', (resource) => {
  expect(() => scope.resolve(resource)).toThrow();
});
