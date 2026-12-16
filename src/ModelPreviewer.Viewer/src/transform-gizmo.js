import {
  BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial,
  PlaneGeometry, Raycaster, Scene, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { canvasPoint } from './mesh-pivot.js';
import { AXIS_COLORS } from './orientation.js';

const WORLD_AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const BACK = WORLD_AXES[2];
const UP = WORLD_AXES[1];
const NEUTRAL = 0xd8d8d8;
const SELECTED = new Color(0xffcf54);
const AXIS_NAMES = ['X', 'Y', 'Z'];
const TOOL_SIZE = { move: 90, rotate: 58, scale: 62 };
const RING_RADIUS = 0.85;
const SCALE_LENGTH = 0.94;
const PLANE_SIDE = 0.235;
const PLANE_BORDER = 0.018;
const PLANE_OFFSET = 0.135;
const CAP_LIGHT = new Vector3(0.7, 0.35, 0.6).normalize();

function shadeCap(geometry) {
  const normals = geometry.getAttribute('normal');
  const normal = new Vector3();
  const colors = new Float32Array(normals.count * 3);
  for (let vertex = 0; vertex < normals.count; vertex++) {
    const shade = 0.62 + 0.38 * Math.max(0, normal.fromBufferAttribute(normals, vertex).dot(CAP_LIGHT));
    colors.fill(shade, vertex * 3, vertex * 3 + 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

export function createTransformGizmo(canvas, view, scaleAxis) {
  const scene = new Scene();
  const root = new Group();
  const ray = new Raycaster();
  const eye = new Vector3();
  const resources = new Set();
  const tools = { move: [], rotate: [], scale: [] };
  let activeTool = 'rotate';
  let shown = true;
  let hovered = null;
  let selected = null;
  let scaleGrip = null;
  scene.add(root);

  function mesh(parent, geometry, material) {
    const part = new Mesh(geometry, material);
    resources.add(geometry).add(material);
    parent.add(part);
    return part;
  }

  function entry(tool, kind, index, color, label, opacity = 1) {
    const group = new Group();
    root.add(group);
    const material = new MeshBasicMaterial({ color, opacity, transparent: opacity < 1, side: DoubleSide });
    const hitMaterial = new MeshBasicMaterial({ side: DoubleSide });
    const item = { kind, index, axis: WORLD_AXES[index], color, label, opacity, group, material, hitMaterial, targets: [] };
    tools[tool].push(item);
    return item;
  }

  function addTarget(item, geometry) {
    const target = mesh(item.group, geometry, item.hitMaterial);
    target.visible = false;
    item.targets.push(target);
    return target;
  }

  for (const [index, axis] of WORLD_AXES.entries()) {
    const item = entry('rotate', 'ring', index, AXIS_COLORS[index], `${AXIS_NAMES[index]} 轴旋转`, 0.92);
    mesh(item.group, new TorusGeometry(RING_RADIUS, 0.020, 6, 80), item.material);
    addTarget(item, new TorusGeometry(RING_RADIUS, 0.074, 6, 48));
    item.group.quaternion.setFromUnitVectors(BACK, axis);
  }

  for (const [index, axis] of WORLD_AXES.entries()) {
    for (const tool of ['move', 'scale']) {
      const moving = tool === 'move';
      const item = entry(tool, moving ? 'axis' : 'scale', index, AXIS_COLORS[index], `${AXIS_NAMES[index]} 轴${moving ? '平移' : '缩放'}`);
      const length = moving ? 0.79 : SCALE_LENGTH;
      const shaftRadius = moving ? 0.015 : 0.019;
      const hitRadius = moving ? 0.045 : 0.066;
      const capPosition = moving ? 0.89 : length;
      item.group.quaternion.setFromUnitVectors(UP, axis);
      const shaft = mesh(item.group, new CylinderGeometry(shaftRadius, shaftRadius, length, 10), item.material);
      shaft.position.y = length / 2;
      item.detail = item.material.clone();
      item.detail.vertexColors = true;
      const capGeometry = moving ? new ConeGeometry(0.079, 0.22, 16) : new BoxGeometry(0.16, 0.16, 0.16);
      const cap = mesh(item.group, shadeCap(capGeometry), item.detail);
      cap.position.y = capPosition;
      if (!moving) Object.assign(item, { shaft, cap });
      addTarget(item, new CylinderGeometry(hitRadius, hitRadius, length, 8)).position.y = length / 2;
      addTarget(item, new BoxGeometry(0.22, 0.23, 0.22)).position.y = capPosition;
    }
    const plane = entry('move', 'plane', index, AXIS_COLORS[index], `${AXIS_NAMES[(index + 1) % 3]}${AXIS_NAMES[(index + 2) % 3]} 平面平移`, 0.26);
    plane.axes = [WORLD_AXES[(index + 1) % 3], WORLD_AXES[(index + 2) % 3]];
    plane.group.quaternion.setFromUnitVectors(BACK, axis);
    plane.detail = new MeshBasicMaterial({ color: plane.color });
    const inset = PLANE_SIDE - 2 * PLANE_BORDER;
    const edge = (PLANE_SIDE - PLANE_BORDER) / 2;
    mesh(plane.group, new PlaneGeometry(inset, inset), plane.material);
    for (const sign of [-1, 1]) {
      mesh(plane.group, new BoxGeometry(PLANE_SIDE, PLANE_BORDER, PLANE_BORDER), plane.detail).position.y = sign * edge;
      mesh(plane.group, new BoxGeometry(PLANE_BORDER, inset, PLANE_BORDER), plane.detail).position.x = sign * edge;
    }
    addTarget(plane, new BoxGeometry(PLANE_SIDE, PLANE_SIDE, PLANE_BORDER));
  }

  const free = entry('move', 'free', 3, NEUTRAL, '屏幕平面平移');
  mesh(free.group, new SphereGeometry(0.028, 12, 8), free.material);
  addTarget(free, new SphereGeometry(0.055, 10, 6));
  const uniform = entry('scale', 'dolly', 3, NEUTRAL, '等比缩放');
  mesh(uniform.group, new BoxGeometry(0.19, 0.19, 0.19), uniform.material);
  addTarget(uniform, new BoxGeometry(0.26, 0.26, 0.26));

  function update(camera) {
    const depth = -eye.copy(view.pivot).applyMatrix4(camera.matrixWorldInverse).z;
    root.visible = shown && depth > camera.near && depth < camera.far;
    if (!root.visible) return;
    const height = camera.isOrthographicCamera ? camera.top - camera.bottom : 2 * depth * Math.tan(camera.fov * Math.PI / 360);
    const size = Math.min(TOOL_SIZE[activeTool], 0.36 * Math.min(canvas.clientWidth, canvas.clientHeight));
    root.scale.setScalar(height * size / Math.max(canvas.clientHeight, 1));
    root.position.copy(view.pivot);
    if (camera.isOrthographicCamera) eye.copy(BACK).applyQuaternion(camera.quaternion);
    else eye.subVectors(camera.position, view.pivot).normalize();
    for (const [tool, items] of Object.entries(tools)) {
      for (const item of items) {
        item.group.visible = tool === activeTool;
        if (!item.group.visible) continue;
        if (item.kind === 'plane') {
          item.group.visible = Math.abs(item.axis.dot(eye)) > 0.14;
          item.group.position.copy(item.axes[0]).multiplyScalar(eye.dot(item.axes[0]) < 0 ? -PLANE_OFFSET : PLANE_OFFSET)
            .addScaledVector(item.axes[1], eye.dot(item.axes[1]) < 0 ? -PLANE_OFFSET : PLANE_OFFSET);
        } else if (item.axis && item.kind !== 'ring') item.group.visible = Math.abs(item.axis.dot(eye)) < 0.995;
      }
    }
    root.updateMatrixWorld(true);
  }

  function highlight(nextHover, nextSelection = selected) {
    if (hovered === nextHover && selected === nextSelection) return false;
    hovered = nextHover;
    selected = nextSelection;
    for (const item of Object.values(tools).flat()) {
      const active = item === hovered || item === selected;
      item.material.color.set(item.color).lerp(SELECTED, active ? 0.77 : 0);
      item.material.opacity = active ? Math.max(item.opacity, 0.72) : item.opacity;
      item.detail?.color.copy(item.material.color);
    }
    return true;
  }

  function projectDirection(origin, delta, camera) {
    const start = origin.clone().project(camera);
    const end = origin.clone().add(delta).project(camera);
    return new Vector2((end.x - start.x) * canvas.clientWidth / 2, (start.y - end.y) * canvas.clientHeight / 2);
  }

  function projectAxis(axis, camera) {
    return projectDirection(view.pivot, axis.clone().multiplyScalar(root.scale.x * 0.25), camera);
  }

  function resizeScaleHandle(item, factor) {
    item.shaft.scale.y = factor;
    item.shaft.position.y = SCALE_LENGTH * factor / 2;
    item.cap.position.y = SCALE_LENGTH * factor;
  }

  return {
    pick(event, camera) {
      update(camera);
      if (!root.visible) return null;
      ray.setFromCamera(canvasPoint(canvas, event), camera);
      const visible = tools[activeTool].filter((item) => item.group.visible);
      const hits = ray.intersectObjects(visible.flatMap((item) => item.targets), false);
      const hit = hits.find(({ object }) => object === uniform.targets[0]) ?? hits[0];
      return hit ? { item: visible.find((item) => item.targets.includes(hit.object)), point: hit.point } : null;
    },
    grip({ item, point }, camera) {
      if (item.kind === 'free') return (dx, dy) => view.panPixels(dx, dy);
      if (item.kind === 'dolly') return (dx, dy) => view.dollyPixels(dy - dx);
      if (item.kind === 'ring') {
        const { axis } = item;
        const radial = point.clone().sub(view.pivot);
        radial.addScaledVector(axis, -radial.dot(axis)).setLength(root.scale.x * RING_RADIUS);
        const tangent = new Vector3().crossVectors(axis, radial).multiplyScalar(0.1);
        const onScreen = projectDirection(radial.add(view.pivot), tangent, camera);
        // 环几乎侧对相机时，抓点切线可能指向视线，改用环在屏幕上的长轴。
        const direction = (onScreen.lengthSq() >= 1 ? onScreen : projectAxis(tangent.crossVectors(axis, eye), camera)).normalize();
        return (dx, dy) => view.rotateAround(axis, -(dx * direction.x + dy * direction.y) / 48);
      }
      if (item.kind === 'scale') {
        const axis = item.axis.clone().multiplyScalar(root.scale.x * SCALE_LENGTH);
        const direction = projectDirection(view.pivot, axis, camera);
        const screenLength = direction.length();
        direction.normalize();
        const depthStep = camera.isPerspectiveCamera ? axis.dot(camera.getWorldDirection(new Vector3())) /
          -view.pivot.clone().applyMatrix4(camera.matrixWorldInverse).z : 0;
        const maxFactor = depthStep < 0 ? Math.min(64, -0.8 / depthStep) : 64;
        let slide = 0;
        scaleGrip = item;
        return (dx, dy) => {
          const pixels = dx * direction.x + dy * direction.y;
          slide += pixels;
          // 透视投影下屏幕距离与世界轴长不是线性关系，反算轴长以对齐拖动位置。
          const projected = Math.max(0, 1 + slide / Math.max(1e-6, screenLength));
          const factor = projected / Math.max(1e-6, 1 + (1 - projected) * depthStep);
          resizeScaleHandle(item, MathUtils.clamp(factor, 0.1, maxFactor));
          scaleAxis(item.index, pixels);
        };
      }
      if (item.kind === 'axis') {
        const onScreen = projectAxis(item.axis, camera);
        const length = onScreen.length();
        const direction = onScreen.normalize();
        const movement = new Vector3();
        const scale = -root.scale.x * 0.25 / Math.max(4, length);
        return (dx, dy) => view.translateCamera(movement.copy(item.axis).multiplyScalar((dx * direction.x + dy * direction.y) * scale));
      }

      const [first, second] = item.axes;
      const firstScreen = projectAxis(first, camera);
      const secondScreen = projectAxis(second, camera);
      const determinant = firstScreen.cross(secondScreen);
      if (Math.abs(determinant) < 5) return (dx, dy) => view.panPixels(dx, dy);
      const scale = -root.scale.x * 0.25 / determinant;
      const movement = new Vector3();
      return (dx, dy) => view.translateCamera(movement.copy(first).multiplyScalar((dx * secondScreen.y - dy * secondScreen.x) * scale)
        .addScaledVector(second, (firstScreen.x * dy - firstScreen.y * dx) * scale));
    },
    endGrip() {
      if (scaleGrip) resizeScaleHandle(scaleGrip, 1);
      scaleGrip = null;
    },
    highlight,
    render(renderer, camera) {
      update(camera);
      if (!root.visible) return;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
    },
    setTool(tool) { if (tools[tool]) activeTool = tool; highlight(null, null); },
    toggle() { shown = !shown; if (!shown) highlight(null, null); return shown; },
    dispose() { for (const resource of resources) resource.dispose(); },
  };
}
