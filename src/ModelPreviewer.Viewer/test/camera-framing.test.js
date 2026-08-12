import { Box3, Vector3 } from 'three';
import { computeFraming } from '../src/camera-framing.js';

test('frames a centered 2x2x2 cube at origin', () => {
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const f = computeFraming(box, { fovDegrees: 45, aspect: 1, padding: 1.1 });

  expect(f.target.x).toBeCloseTo(0, 5);
  expect(f.target.y).toBeCloseTo(0, 5);
  expect(f.target.z).toBeCloseTo(0, 5);

  // distance = radius / tan(22.5deg); radius = 1 * 1.1 = 1.1
  expect(f.distance).toBeCloseTo(1.1 / Math.tan(Math.PI / 8), 4);

  // camera offset along normalized (1, 0.6, 1) scaled by distance
  const dir = new Vector3(1, 0.6, 1).normalize();
  expect(f.position.x).toBeCloseTo(dir.x * f.distance, 4);
  expect(f.position.y).toBeCloseTo(dir.y * f.distance, 4);
  expect(f.position.z).toBeCloseTo(dir.z * f.distance, 4);
});

test('degenerate box does not divide by zero', () => {
  const box = new Box3(new Vector3(0, 0, 0), new Vector3(0, 0, 0));
  const f = computeFraming(box);
  expect(Number.isFinite(f.distance)).toBe(true);
  expect(Number.isFinite(f.position.x)).toBe(true);
});

test('portrait (narrow) aspect requires more distance than landscape (wide)', () => {
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const portrait = computeFraming(box, { aspect: 0.5 }).distance;
  const landscape = computeFraming(box, { aspect: 2 }).distance;
  // A narrow window must fit the model's width, so the camera backs up farther.
  expect(portrait).toBeGreaterThan(landscape);
});
