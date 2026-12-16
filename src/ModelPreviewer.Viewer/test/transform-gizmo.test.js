import { OrthographicCamera, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { createTransformGizmo } from '../src/transform-gizmo.js';

function setup(camera = new OrthographicCamera(-4, 4, 4, -4, 0.01, 100)) {
  const canvas = { clientWidth: 480, clientHeight: 480, getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 480 }) };
  const view = { pivot: new Vector3(), rotateAround: vi.fn(), dollyPixels: vi.fn() };
  const scaleAxis = vi.fn();
  const gizmo = createTransformGizmo(canvas, view, scaleAxis);
  function lookFrom(x, y, z) {
    camera.position.set(x, y, z);
    camera.lookAt(view.pivot);
    camera.updateMatrixWorld();
  }
  lookFrom(0, 0, 10);
  return { view, gizmo, camera, scaleAxis, lookFrom,
    pick: (clientX, clientY) => gizmo.pick({ clientX, clientY }, camera) };
}

test('只命中三色旋转环，侧视的 X、Y 环也沿实际切线响应', () => {
  const { view, gizmo, camera, pick } = setup();
  expect(pick(282, 198)).toBeNull();
  const x = pick(240, 215);
  const y = pick(215, 240);
  const z = pick(275, 205);
  expect([x.item.index, y.item.index, z.item.index]).toEqual([0, 1, 2]);
  gizmo.grip(x, camera)(0, 27);
  gizmo.grip(y, camera)(27, 0);
  gizmo.grip(z, camera)(20, 20);
  expect(view.rotateAround.mock.calls.map(([axis]) => axis.toArray())).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  for (const [, angle] of view.rotateAround.mock.calls) expect(Math.abs(angle)).toBeGreaterThan(0.45);
  gizmo.dispose();
});

test('轴端只发送所选轴的拖动增量，中心方块单独变焦', () => {
  const { view, gizmo, camera, scaleAxis, lookFrom, pick } = setup();
  gizmo.setTool('scale');
  gizmo.grip(pick(298, 240), camera)(20, 11);
  gizmo.grip(pick(240, 182), camera)(11, -20);
  lookFrom(10, 0, 0);
  gizmo.grip(pick(182, 240), camera)(-20, 11);
  expect(scaleAxis.mock.calls).toEqual([[0, 20], [1, 20], [2, 20]]);
  expect(view.dollyPixels).not.toHaveBeenCalled();

  lookFrom(0.2, 1.2, 10);
  gizmo.grip(pick(240, 240), camera)(10, -5);
  expect(view.dollyPixels).toHaveBeenCalledExactlyOnceWith(-15);
  expect(scaleAxis).toHaveBeenCalledTimes(3);
  gizmo.dispose();
});

test.each(['正交', '透视'])('%s视图下选中轴端沿屏幕投影跟随并在松开时复位', (projection) => {
  const { view, gizmo, camera, scaleAxis, lookFrom, pick } = setup(projection === '透视' ? new PerspectiveCamera(45, 1, 0.01, 100) : undefined);
  lookFrom(4, 2, 10);
  gizmo.setTool('scale');
  let root;
  const renderer = { clearDepth() {}, render(scene) { root = scene.children[0]; } };
  function project(vector) { return new Vector2((vector.x + 1) * 240, (1 - vector.y) * 240); }
  function screenPosition(mesh) { return project(mesh.getWorldPosition(new Vector3()).project(camera)); }
  gizmo.render(renderer, camera);
  const [xCap, yCap] = root.children.filter((group) => group.visible).map((group) => group.children[1]);
  const xStart = screenPosition(xCap);
  const yStart = screenPosition(yCap);
  const direction = xStart.clone().sub(project(view.pivot.clone().project(camera))).normalize();
  const hit = pick(xStart.x, xStart.y);
  expect(hit.item.index).toBe(0);
  const grip = gizmo.grip(hit, camera);
  const perpendicular = new Vector2(direction.y, -direction.x);
  for (const [delta, expected] of [[28, 28], [-46, -18]]) {
    const pointer = direction.clone().multiplyScalar(delta).addScaledVector(perpendicular, 12);
    grip(pointer.x, pointer.y);
    gizmo.render(renderer, camera);
    expect(screenPosition(xCap).distanceTo(xStart.clone().addScaledVector(direction, expected))).toBeLessThan(1e-6);
    expect(screenPosition(yCap).distanceTo(yStart)).toBe(0);
    expect(scaleAxis.mock.lastCall[1]).toBeCloseTo(delta);
  }
  gizmo.endGrip();
  gizmo.render(renderer, camera);
  expect(screenPosition(xCap).distanceTo(xStart)).toBe(0);
  gizmo.dispose();
});
