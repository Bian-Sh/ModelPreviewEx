import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { computeFraming, DEFAULT_DIRECTION, normalizePadding } from '../src/camera-framing.js';

test('frames a centered 2x2x2 cube at origin', () => {
  const box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const frame = computeFraming(box, { fovDegrees: 45, aspect: 1, padding: 12 });

  expect(frame.target.toArray()).toEqual([0, 0, 0]);
  expect(frame.position.clone().normalize().distanceTo(DEFAULT_DIRECTION)).toBeLessThan(1e-10);
  expect(frame.position.length()).toBeCloseTo(frame.distance, 10);
});

test.each([[-1, 0], [0, 0], [12.6, 13], [40, 40], [250, 40], [NaN, 12], ['1', 12]])(
  'normalizes padding %s to %s', (input, expected) => {
    expect(normalizePadding(input)).toBe(expected);
  },
);

test.each([
  [[2, 2, 2], [0, 0, 0], 1, 0],
  [[350, 1, 2], [70, 1, -30], 0.12, 12],
  [[3, 0, 16], [5, 1, 3], 0.7, 40],
  [[1, 400, 2], [400, 7, 10], 7, 12],
  [[1e9, 1e8, 2e8], [7e8, -2e9, 3e9], 1.4, 0],
  [[1e-10, 3e-9, 8e-9], [5e-10, -2e-9, 3e-9], 0.3, 40],
])('fits the limiting projected corner: size %j, center %j, aspect %s, padding %s', (size, center, aspect, padding) => {
  const box = new Box3().setFromCenterAndSize(new Vector3(...center), new Vector3(...size));
  const direction = new Vector3(2, 1, -3).normalize();
  const frame = computeFraming(box, { direction, aspect, padding });
  const camera = new PerspectiveCamera(45, aspect, frame.distance / 10000, frame.distance * 100);
  camera.position.copy(frame.position);
  camera.lookAt(frame.target);
  camera.updateMatrixWorld();
  let limit = 0;
  for (const cornerX of [box.min.x, box.max.x]) {
    for (const cornerY of [box.min.y, box.max.y]) {
      for (const cornerZ of [box.min.z, box.max.z]) {
        const point = new Vector3(cornerX, cornerY, cornerZ).project(camera);
        expect(point.z).toBeGreaterThan(-1);
        expect(point.z).toBeLessThan(1);
        limit = Math.max(limit, Math.abs(point.x), Math.abs(point.y));
      }
    }
  }
  expect(limit).toBeCloseTo(1 - padding / 100, 9);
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
