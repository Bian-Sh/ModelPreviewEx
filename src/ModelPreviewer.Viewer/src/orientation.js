import { Vector3 } from 'three';

export const AXIS_COLORS = Object.freeze([0xda4738, 0x88c33d, 0x4277ed]);
export const VIEW_AXES = Object.freeze([
  { name: 'right', label: '右视', axis: 'X', point: [1, 0, 0], color: AXIS_COLORS[0] },
  { name: 'left', label: '左视', axis: 'X', point: [-1, 0, 0] },
  { name: 'top', label: '俯视', axis: 'Y', point: [0, 1, 0], color: AXIS_COLORS[1] },
  { name: 'bottom', label: '仰视', axis: 'Y', point: [0, -1, 0] },
  { name: 'front', label: '前视', axis: 'Z', point: [0, 0, 1], color: AXIS_COLORS[2] },
  { name: 'back', label: '后视', axis: 'Z', point: [0, 0, -1] },
]);

export function directionForView(name) {
  const axis = VIEW_AXES.find((entry) => entry.name === name);
  if (!axis) throw new RangeError(`未知视角：${name}`);
  return new Vector3(...axis.point).normalize();
}
