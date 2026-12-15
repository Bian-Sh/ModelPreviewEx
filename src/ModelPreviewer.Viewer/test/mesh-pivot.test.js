import { Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { meshCentroid, pickMeshPoint } from '../src/mesh-pivot.js';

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
