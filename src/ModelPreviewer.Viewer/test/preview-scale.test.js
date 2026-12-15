import { Box3, BoxGeometry, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createPreviewScale } from '../src/preview-scale.js';
import { createViewControls } from '../src/view-controls.js';

function setup() {
  const model = new Mesh(new BoxGeometry(2, 4, 6));
  model.position.set(8, 4, -6);
  const bounds = new Box3().setFromObject(model);
  return { model, bounds, preview: createPreviewScale(model, bounds) };
}

test.each([0, 1, 2])('轴 %s 独立缩放，保持世界锚点和原始模型变换', (axis) => {
  const { model, bounds, preview } = setup();
  const original = bounds.clone();
  const pivot = new Vector3(7, 4.5, -5);
  const localAnchor = model.worldToLocal(pivot.clone());
  const drag = Math.log(2) / 0.012;
  expect(preview.alongAxis(axis, drag, pivot)).toBe(true);
  expect(model.localToWorld(localAnchor.clone()).distanceTo(pivot)).toBeLessThan(1e-10);
  const size = original.getSize(new Vector3());
  size.setComponent(axis, size.getComponent(axis) * 2);
  expect(bounds.getSize(new Vector3()).distanceTo(size)).toBeLessThan(1e-10);
  expect(new Box3().setFromObject(model).getSize(new Vector3()).distanceTo(size)).toBeLessThan(1e-10);
  expect(model.position.toArray()).toEqual([8, 4, -6]);
  expect(model.scale.toArray()).toEqual([1, 1, 1]);

  preview.alongAxis(axis, -drag, pivot);
  expect(bounds.min.distanceTo(original.min)).toBeLessThan(1e-10);
  preview.alongAxis(axis, drag, pivot);
  preview.reset();
  expect(bounds.equals(original)).toBe(true);
});

test('大幅轴向缩放更新裁剪范围，但不连带变焦', () => {
  const { bounds, preview } = setup();
  const camera = new PerspectiveCamera(45, 1);
  const controls = new OrbitControls(camera);
  const view = createViewControls(camera, controls, bounds, 12);
  const eye = view.renderCamera().position.clone();
  const far = view.renderCamera().far;
  preview.alongAxis(0, 1000, view.pivot);
  view.updateBounds();
  view.update(0, 0);
  expect(view.renderCamera().position.distanceTo(eye)).toBeLessThan(1e-10);
  expect(view.renderCamera().far).toBeGreaterThan(far);
  view.dollyPixels(40);
  expect(view.renderCamera().position.distanceTo(eye)).toBeGreaterThan(0.1);
});
