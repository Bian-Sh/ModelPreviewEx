import { Matrix4, MathUtils, Vector3 } from 'three';

export const DEFAULT_PADDING = 12;
export const DEFAULT_DIRECTION = Object.freeze(new Vector3(1, 0.6, 1).normalize());
const UP = new Vector3(0, 1, 0);
const ORIGIN = new Vector3();

export function normalizePadding(value) {
  return Number.isFinite(value) ? MathUtils.clamp(Math.round(value), 0, 40) : DEFAULT_PADDING;
}

export function halfDepth(halfSize, direction) {
  return halfSize.x * Math.abs(direction.x) + halfSize.y * Math.abs(direction.y) + halfSize.z * Math.abs(direction.z);
}

export function computeFraming(box, {
  fovDegrees = 45, aspect = 1, padding = DEFAULT_PADDING, direction = DEFAULT_DIRECTION, orthographic = false, roll = 0,
} = {}) {
  const target = box.getCenter(new Vector3());
  const halfSize = box.getSize(new Vector3()).multiplyScalar(0.5);
  const radius = halfSize.length() || 1e-6;
  const back = direction.clone().normalize();
  const basis = new Matrix4().lookAt(back, ORIGIN, UP);
  const right = new Vector3().setFromMatrixColumn(basis, 0);
  const up = new Vector3().setFromMatrixColumn(basis, 1);
  if (roll) {
    right.applyAxisAngle(back, roll);
    up.applyAxisAngle(back, roll);
  }
  const limit = 1 - normalizePadding(padding) / 100;
  const vertical = Math.tan(MathUtils.degToRad(fovDegrees) * 0.5) * limit;
  const horizontal = vertical * aspect;
  const corner = new Vector3();
  let distance = halfDepth(halfSize, back) + radius * 0.005;

  for (const signX of [-1, 1]) {
    for (const signY of [-1, 1]) {
      for (const signZ of [-1, 1]) {
        corner.set(signX * halfSize.x, signY * halfSize.y, signZ * halfSize.z);
        const depth = orthographic ? 0 : corner.dot(back);
        distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / horizontal,
          depth + Math.abs(corner.dot(up)) / vertical);
      }
    }
  }

  return { position: target.clone().addScaledVector(back, distance), target, distance, radius };
}
