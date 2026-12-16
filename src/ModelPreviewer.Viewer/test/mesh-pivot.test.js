import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { meshCentroid, pickMeshFocus, pickMeshPoint } from '../src/mesh-pivot.js';

function bounds(root) { return new Box3().setFromObject(root); }

test('uses the closest visible triangle rather than a bounding box hit', () => {
  const root = new Group();
  const rear = new Mesh(new BoxGeometry());
  const front = new Mesh(new BoxGeometry());
  front.position.z = 2;
  root.add(rear, front);
  const camera = new PerspectiveCamera(45, 1, 0.1, 40);
  camera.position.z = 6;
  camera.updateMatrixWorld();
  expect(pickMeshPoint(root, camera, new Vector2()).z).toBeCloseTo(2.5);
  expect(pickMeshPoint(root, camera, new Vector2(0.98, 0.98))).toBeNull();
  front.visible = false;
  expect(pickMeshPoint(root, camera, new Vector2()).z).toBeCloseTo(0.5);
});

test('局部焦点使用命中子网格的世界边界，空白不返回焦点', () => {
  const model = new Group();
  const building = new Mesh(new BoxGeometry(2, 4, 6));
  const parent = new Group();
  parent.scale.set(2, 0.5, 1);
  parent.position.z = 2;
  parent.add(building);
  const other = new Mesh(new BoxGeometry());
  other.position.x = 800;
  model.add(parent, other);
  const camera = new PerspectiveCamera(45, 1, 0.01, 2000);
  camera.position.z = 12;
  camera.updateMatrixWorld();
  const scene = bounds(model);
  const focus = pickMeshFocus(model, camera, new Vector2(), scene);
  expect(focus.point.z).toBeCloseTo(5);
  expect(focus.bounds.min.toArray()).toEqual([-2, -1, -1]);
  expect(focus.bounds.max.toArray()).toEqual([2, 1, 5]);
  expect(pickMeshFocus(model, camera, new Vector2(0.98, 0.98), scene)).toBeNull();
});

test('单一合并网格只返回表面点，不把整场 AABB 当作局部边界', () => {
  const model = new Mesh(new BoxGeometry(800, 10, 100));
  const camera = new PerspectiveCamera(45, 1, 0.01, 2000);
  camera.position.z = 120;
  camera.updateMatrixWorld();
  const { point, bounds: local } = pickMeshFocus(model, camera, new Vector2(), bounds(model));
  expect(point.z).toBeCloseTo(50);
  expect(local).toBeNull();
});

test('有实例编号时只取命中实例的世界包围盒', () => {
  const model = new InstancedMesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial(), 2);
  model.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 8));
  model.setMatrixAt(1, new Matrix4().makeTranslation(80, 0, 1));
  const camera = new PerspectiveCamera(45, 1, 0.01, 200);
  camera.position.z = 20;
  camera.updateMatrixWorld();
  const { point, bounds: local } = pickMeshFocus(model, camera, new Vector2(), bounds(model));
  expect(point.z).toBeCloseTo(9);
  expect(local.getCenter(new Vector3()).toArray()).toEqual([0, 0, 8]);
  expect(local.getSize(new Vector3()).toArray()).toEqual([2, 2, 2]);
});

test('computes a volume centroid for a welded closed shell in world coordinates', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 6, 0, 0, 0, 2, 0, 0, 0, 4], 3));
  geometry.setIndex([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  const model = new Mesh(geometry.toNonIndexed(), new MeshBasicMaterial());
  model.position.set(10, 20, 30);
  expect(meshCentroid(model, bounds(model)).distanceTo(new Vector3(11.5, 20.5, 31))).toBeLessThan(1e-10);
});

test('uses the area centroid of an open triangular surface', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 9, 0, 0, 0, 3, 0], 3));
  const triangle = new Mesh(geometry);
  expect(meshCentroid(triangle, bounds(triangle)).distanceTo(new Vector3(3, 1, 0))).toBeLessThan(1e-10);
});
