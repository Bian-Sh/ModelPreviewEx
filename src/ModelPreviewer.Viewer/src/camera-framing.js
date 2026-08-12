import { Vector3, MathUtils } from 'three';

// Computes a camera position/target that fits the given bounding box on screen.
// The camera is placed along a fixed 3/4 view direction (1, 0.6, 1).
export function computeFraming(box, { fovDegrees = 45, aspect = 1, padding = 1.1 } = {}) {
  const target = new Vector3();
  box.getCenter(target);

  const size = new Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
  const radius = (maxDim / 2) * padding;

  const halfFov = MathUtils.degToRad(fovDegrees) / 2;
  const tanHalf = Math.tan(halfFov);
  const distanceV = radius / tanHalf;            // fit vertically
  const distanceH = radius / (tanHalf * aspect); // fit horizontally
  const distance = Math.max(distanceV, distanceH);

  const dir = new Vector3(1, 0.6, 1).normalize();
  const position = target.clone().add(dir.multiplyScalar(distance));

  return { position, target, distance, radius };
}
