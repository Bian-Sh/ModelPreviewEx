import { Box3, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeFraming, DEFAULT_DIRECTION } from '../src/camera-framing.js';
import { createViewControls, ORIENTATION_DURATION, PREVIEW_NEAR } from '../src/view-controls.js';
import { directionForView, VIEW_AXES } from '../src/orientation.js';

function setup() {
  const box = new Box3(new Vector3(8, 2, -6), new Vector3(28, 6, -4));
  const camera = new PerspectiveCamera(45, 1);
  const controls = new OrbitControls(camera);
  const view = createViewControls(camera, controls, box, 12);
  return { box, camera, controls, view };
}

test('changing padding and viewport size preserves the Dolly ratio and pan', () => {
  const { box, camera, controls, view } = setup();
  const shift = new Vector3(0, 0.2, 0.1);
  controls.target.add(shift);
  camera.position.add(shift);
  const target = controls.target.clone();
  view.zoom(false);
  const ratio = controls.getDistance() / computeFraming(box).distance;
  expect(ratio).toBeGreaterThan(1);

  view.reframe(0.35, 40);
  expect(controls.target.distanceTo(target)).toBeLessThan(1e-10);
  expect(controls.getDistance()).toBeCloseTo(computeFraming(box, { aspect: 0.35, padding: 40 }).distance * ratio, 9);
  expect(camera.aspect).toBe(0.35);
});

test('reset restores default orientation, model center and fit using current padding', () => {
  const { box, camera, controls, view } = setup();
  view.reframe(0.22, 5);
  view.zoom(false);
  controls.target.add(new Vector3(1, 1, 1));
  controls.rotateLeft(1.2);
  view.reset();

  const frame = computeFraming(box, { aspect: 0.22, padding: 5 });
  expect(controls.target.toArray()).toEqual(frame.target.toArray());
  expect(controls.getDistance()).toBeCloseTo(frame.distance, 9);
  expect(camera.position.clone().sub(controls.target).normalize().distanceTo(DEFAULT_DIRECTION)).toBeLessThan(1e-10);
});

test('Dolly limits prevent entering the centered model and allow backing out again', () => {
  const { controls, view } = setup();
  for (let count = 0; count < 100; count++) view.zoom(true);
  const nearest = controls.getDistance();
  expect(nearest).toBeCloseTo(controls.minDistance, 9);
  for (let count = 0; count < 100; count++) view.zoom(false);
  expect(controls.getDistance()).toBeCloseTo(controls.maxDistance, 9);
  expect(controls.getDistance()).toBeGreaterThan(nearest);
});

test.each(VIEW_AXES.map(({ name, point }) => [name, point]))('uses the loaded scene axes for %s', (name, point) => {
  const { camera, controls, view } = setup();
  view.selectOrientation(name, 0);
  view.update(ORIENTATION_DURATION, 0);
  const offset = camera.position.clone().sub(controls.target).normalize();
  expect(directionForView(name).toArray()).toEqual(point);
  expect(offset.distanceTo(new Vector3(...point))).toBeLessThan(2e-6);
  expect(view.orientation).toBe(name);
});

test('direction transitions preserve zoom, pan, padding and restore the last free orientation', () => {
  const { box, camera, controls, view } = setup();
  view.reframe(0.65, 30);
  view.zoom(false);
  const shift = new Vector3(0, -0.4, 0.5);
  camera.position.add(shift);
  controls.target.add(shift);
  const target = controls.target.clone();
  const startDistance = controls.getDistance();
  const startDirection = camera.position.clone().sub(target).normalize();

  view.selectOrientation('left', 100);
  view.update(100 + ORIENTATION_DURATION / 2, 0);
  const between = camera.position.clone().sub(target).normalize();
  expect(between.distanceTo(startDirection)).toBeGreaterThan(0.1);
  expect(between.distanceTo(directionForView('left'))).toBeGreaterThan(0.1);
  view.update(100 + ORIENTATION_DURATION, 0);
  expect(controls.target.distanceTo(target)).toBeLessThan(1e-10);
  expect(controls.getDistance() / computeFraming(box, { aspect: 0.65, padding: 30, direction: directionForView('left') }).distance)
    .toBeCloseTo(startDistance / computeFraming(box, { aspect: 0.65, padding: 30, direction: startDirection }).distance, 9);

  view.selectOrientation('free', 1000);
  view.update(1000 + ORIENTATION_DURATION, 0);
  expect(controls.getDistance()).toBeCloseTo(startDistance, 9);
  expect(camera.position.clone().sub(target).normalize().distanceTo(startDirection)).toBeLessThan(1e-9);
});

test('changing pivot preserves the image and keeps the picked pixel fixed during an axis orbit', () => {
  const { box, view } = setup();
  const pivot = box.getCenter(new Vector3()).add(new Vector3(3, 0.6, 1));
  const before = view.renderCamera();
  const position = before.position.clone();
  const quaternion = before.quaternion.clone();
  const pixel = pivot.clone().project(before);
  expect(view.setPivot(pivot)).toBe(true);
  const after = view.renderCamera();
  expect(after.position.distanceTo(position)).toBeLessThan(1e-9);
  expect(1 - Math.abs(after.quaternion.dot(quaternion))).toBeLessThan(1e-10);
  view.rotateAround(new Vector3(0, 1, 0), 0.6);
  const rotated = pivot.clone().project(view.renderCamera());
  expect(rotated.x).toBeCloseTo(pixel.x, 9);
  expect(rotated.y).toBeCloseTo(pixel.y, 9);
  expect(view.pivot.toArray()).toEqual(pivot.toArray());
});

test.each([
  ['X', 'front', [1, 0, 0]],
  ['Y', 'front', [0, 1, 0]],
  ['Z', 'right', [0, 0, 1]],
  ['Z（正对转轴）', 'front', [0, 0, 1]],
])('%s 环可连续转过整圈，且经过相机极点时不翻转', (_name, startView, axisComponents) => {
  const { box, view } = setup();
  view.selectOrientation(startView, 0);
  view.update(ORIENTATION_DURATION, 0);
  const pivot = box.getCenter(new Vector3()).add(new Vector3(0.8, 0.4, 0.2));
  expect(view.setPivot(pivot)).toBe(true);
  const lens = view.renderCamera();
  const pose = lens.quaternion.clone();
  const anchor = pivot.clone().project(lens);
  const axis = new Vector3(...axisComponents);
  const angle = Math.PI / 16;
  view.beginManual();
  for (let step = 1; step <= 80; step++) {
    view.rotateAround(axis, angle);
    view.update(ORIENTATION_DURATION + step, 0);
    const camera = view.renderCamera();
    const expected = new Quaternion().setFromAxisAngle(axis, step * angle).multiply(pose);
    expect(camera.quaternion.angleTo(expected)).toBeLessThan(1e-5);
    const actual = pivot.clone().project(camera);
    expect(actual.x).toBeCloseTo(anchor.x, 8);
    expect(actual.y).toBeCloseTo(anchor.y, 8);
  }
  view.endManual();
});

test('轴环转动后标准视角恢复竖直，切回 Free 恢复转动后的完整朝向', () => {
  const { view } = setup();
  view.rotateAround(new Vector3(0, 0, 1), 1.1);
  const rotated = view.renderCamera().quaternion.clone();
  view.selectOrientation('front', 0);
  view.update(ORIENTATION_DURATION, 0);
  expect(view.renderCamera().quaternion.angleTo(new Quaternion())).toBeLessThan(1e-7);
  view.selectOrientation('free', 1000);
  view.update(1000 + ORIENTATION_DURATION, 0);
  expect(view.renderCamera().quaternion.angleTo(rotated)).toBeLessThan(1e-7);
});

test('orthographic projection keeps center scale and does not reset the current pivot', () => {
  const { view, controls } = setup();
  const distance = controls.getDistance();
  const position = view.renderCamera().position.clone();
  view.toggleProjection();
  const lens = view.renderCamera();
  expect(lens.isOrthographicCamera).toBe(true);
  expect(lens.top).toBeCloseTo(distance * Math.tan(Math.PI / 8), 9);
  expect(lens.position.distanceTo(position)).toBeLessThan(1e-10);
});

test('manual orbit and fly never replace a picked model pivot', () => {
  const { box, view } = setup();
  const pivot = box.getCenter(new Vector3()).add(new Vector3(1.4, 0.3, 0.1));
  expect(view.setPivot(pivot)).toBe(true);
  const before = pivot.clone().project(view.renderCamera());
  view.beginManual();
  view.orbitPixels(28, 10, 480);
  const after = pivot.clone().project(view.renderCamera());
  expect(after.x).toBeCloseTo(before.x, 9);
  expect(after.y).toBeCloseTo(before.y, 9);
  view.lookPixels(28, 10);
  view.fly(1, 0, 1, 0.125, false);
  expect(view.pivot.toArray()).toEqual(pivot.toArray());
  view.orbitPixels(-5, 8, 480);
  expect(view.pivot.toArray()).toEqual(pivot.toArray());
  view.endManual();
});

test('axis move translates the eye without changing the anchor or lens direction', () => {
  const { view } = setup();
  const pivot = view.pivot.clone();
  const camera = view.renderCamera();
  const originalEye = camera.position.clone();
  const originalDirection = camera.quaternion.clone();
  const movement = new Vector3(0.3, 0, 0);
  view.translateCamera(movement);
  const moved = view.renderCamera();
  expect(moved.position.distanceTo(originalEye.add(movement))).toBeLessThan(1e-9);
  expect(1 - Math.abs(moved.quaternion.dot(originalDirection))).toBeLessThan(1e-10);
  expect(view.pivot.toArray()).toEqual(pivot.toArray());
});

test.each([20, 0.001, 1e9])('uses a near plane no larger than 0.03 and keeps an object of size %s in view', (size) => {
  const box = new Box3().setFromCenterAndSize(new Vector3(), new Vector3(size, size, size));
  const camera = new PerspectiveCamera(45, 1);
  const view = createViewControls(camera, new OrbitControls(camera), box, 12);
  const lens = view.renderCamera();
  expect(lens.near).toBeGreaterThan(0);
  expect(lens.near).toBeLessThanOrEqual(PREVIEW_NEAR);
  if (size >= 20) expect(lens.near).toBe(PREVIEW_NEAR);
  expect(new Vector3(size / 2, size / 2, size / 2).project(lens).z).toBeGreaterThanOrEqual(-1);
});
