import { OrthographicCamera, PerspectiveCamera, Quaternion, Spherical, Vector2, Vector3 } from 'three';
import { computeFraming, DEFAULT_DIRECTION, halfDepth, normalizePadding } from './camera-framing.js';
import { directionForView } from './orientation.js';

export const ORIENTATION_DURATION = 280;
export const PREVIEW_NEAR = 0.03;
const SCREEN_BACK = new Vector3(0, 0, 1);
const RIGHT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);

function minOrbitDistance(target) {
  return Math.max(1e-18, Math.max(Math.abs(target.x), Math.abs(target.y), Math.abs(target.z)) * Number.EPSILON * 256);
}

export function createViewControls(camera, controls, box, initialPadding) {
  const center = box.getCenter(new Vector3());
  const halfSize = box.getSize(new Vector3()).multiplyScalar(0.5);
  let radius = halfSize.length() || 1e-6;
  const offset = new Vector3();
  const cameraOffset = new Vector3();
  const freeDirection = DEFAULT_DIRECTION.clone();
  const turn = new Quaternion();
  const identity = new Quaternion();
  const perspective = new PerspectiveCamera();
  const orthographic = new OrthographicCamera();
  const screenOffset = new Vector2();
  const right = new Vector3();
  const up = new Vector3();
  const shift = new Vector3();
  const spin = new Quaternion();
  const spherical = new Spherical();
  let padding = normalizePadding(initialPadding);
  let autoRotate = false;
  let orientation = 'free';
  let transition = null;
  let isOrthographic = false;
  let manual = false;
  let roll = 0;
  let freeRoll = 0;
  const pivot = center.clone();
  let looking = false;

  controls.cursor.copy(center);
  controls.maxTargetRadius = radius * 12;
  controls.dampingFactor = 0.085;
  controls.panSpeed = 0.85;

  function fit(direction, aspect = camera.aspect, value = padding, bounds = box) {
    return computeFraming(bounds, { fovDegrees: camera.fov, aspect, padding: value, direction, orthographic: isOrthographic, roll });
  }

  function updateDepth() {
    const direction = offset.subVectors(camera.position, controls.target);
    const distance = direction.length();
    direction.divideScalar(distance || 1);
    const depth = cameraOffset.subVectors(camera.position, center).dot(direction);
    const extent = halfDepth(halfSize, direction);
    const near = Math.min(PREVIEW_NEAR, radius * 0.02, distance * 0.05);
    const far = Math.max(near + radius, depth + extent + radius * 0.02);
    if (camera.near !== near || camera.far !== far) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
    controls.minDistance = minOrbitDistance(controls.target);
  }

  function place(direction, distance, frameDistance) {
    controls.minDistance = minOrbitDistance(controls.target);
    controls.maxDistance = Math.max(frameDistance * 40, distance, controls.minDistance);
    camera.position.copy(controls.target).addScaledVector(direction, Math.max(distance, controls.minDistance));
    controls.update(0);
    updateDepth();
  }

  function currentDirection() {
    return new Vector3().subVectors(camera.position, controls.target).normalize();
  }

  function updateBounds() {
    box.getCenter(center);
    box.getSize(halfSize).multiplyScalar(0.5);
    radius = halfSize.length() || 1e-6;
    controls.maxTargetRadius = radius * 12;
    controls.maxDistance = Math.max(controls.getDistance(), fit(currentDirection()).distance * 40);
    updateDepth();
  }

  function flushDamping() {
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update(0);
    controls.enableDamping = damping;
  }

  function syncAutoRotate() {
    controls.autoRotate = autoRotate && !manual && orientation === 'free' && !transition;
  }

  function reset() {
    const direction = DEFAULT_DIRECTION;
    transition = null;
    orientation = 'free';
    freeDirection.copy(direction);
    flushDamping();
    pivot.copy(center);
    looking = false;
    screenOffset.set(0, 0);
    roll = freeRoll = 0;
    controls.target.copy(center);
    controls.cursor.copy(center);
    const framing = fit(direction);
    place(direction, framing.distance, framing.distance);
    syncAutoRotate();
  }

  function focus(point, bounds = box, start = performance.now()) {
    interrupt();
    flushDamping();
    keepPivotOnPan();
    const direction = currentDirection();
    const target = bounds ? bounds.getCenter(new Vector3()) : point.clone();
    const depth = shift.subVectors(renderCamera().position, target).dot(direction);
    transition = { start, focus: {
      direction, bounds, fromTarget: controls.target.clone(), fromOffset: screenOffset.clone(),
      fromDistance: controls.getDistance(), pointDistance: Math.min(depth / 3, radius * 0.2),
    } };
    pivot.copy(target);
    looking = true;
    syncAutoRotate();
  }

  function reframe(aspect, nextPadding = padding) {
    const direction = currentDirection();
    const ratio = camera.position.distanceTo(controls.target) / fit(direction).distance;
    padding = normalizePadding(nextPadding);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    if (transition?.focus) return;
    const frame = fit(direction);
    place(direction, frame.distance * ratio, frame.distance);
  }

  function selectOrientation(name, start = performance.now()) {
    if (!transition && name === orientation) return;
    flushDamping();
    const from = currentDirection();
    if (orientation === 'free' && !transition) {
      freeDirection.copy(from);
      freeRoll = roll;
    }
    const to = name === 'free' ? freeDirection.clone() : directionForView(name);
    if (Math.abs(to.y) === 1) to.set(0, to.y, 1e-6).normalize();
    const rollDelta = (name === 'free' ? freeRoll : 0) - roll;
    orientation = name;
    transition = {
      start, from, to, rotation: new Quaternion().setFromUnitVectors(from, to),
      ratio: controls.getDistance() / fit(from).distance,
      roll, rollDelta: Math.atan2(Math.sin(rollDelta), Math.cos(rollDelta)),
    };
    syncAutoRotate();
  }

  function interrupt() {
    if (!transition) return;
    if (!transition.focus) orientation = 'free';
    transition = null;
    syncAutoRotate();
  }

  function visibleQuaternion(target) {
    return target.copy(camera.quaternion).multiply(spin.setFromAxisAngle(SCREEN_BACK, roll));
  }

  function renderCamera() {
    const distance = controls.getDistance();
    const lens = isOrthographic ? orthographic : perspective;
    const halfHeight = distance * Math.tan(camera.fov * Math.PI / 360);
    if (isOrthographic) {
      lens.left = -halfHeight * camera.aspect;
      lens.right = -lens.left;
      lens.top = halfHeight;
      lens.bottom = -halfHeight;
    } else {
      lens.fov = camera.fov;
      lens.aspect = camera.aspect;
    }
    lens.near = camera.near;
    lens.far = Math.max(camera.far, distance + Math.max(radius, distance) * 9);
    visibleQuaternion(lens.quaternion);
    right.copy(RIGHT).applyQuaternion(lens.quaternion);
    up.copy(UP).applyQuaternion(lens.quaternion);
    lens.position.copy(camera.position).addScaledVector(right, screenOffset.x * distance)
      .addScaledVector(up, screenOffset.y * distance);
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    return lens;
  }

  function setPivot(point) {
    interrupt();
    const lens = renderCamera();
    const direction = currentDirection();
    shift.subVectors(lens.position, point);
    const depth = shift.dot(direction);
    if (depth <= 0) return false;
    screenOffset.set(shift.dot(right) / depth, shift.dot(up) / depth);
    pivot.copy(point);
    looking = false;
    controls.target.copy(pivot);
    controls.cursor.copy(pivot);
    place(direction, depth, fit(direction).distance);
    return true;
  }

  function keepPivotOnPan() {
    if (looking || controls.target.equals(pivot)) return;
    shift.subVectors(controls.target, pivot);
    const distance = controls.getDistance();
    const quaternion = visibleQuaternion(perspective.quaternion);
    screenOffset.x += shift.dot(right.copy(RIGHT).applyQuaternion(quaternion)) / distance;
    screenOffset.y += shift.dot(up.copy(UP).applyQuaternion(quaternion)) / distance;
    camera.position.sub(shift);
    controls.target.copy(pivot);
  }

  function translateCamera(worldOffset) {
    renderCamera();
    const direction = currentDirection();
    const distance = controls.getDistance();
    const horizontal = screenOffset.x * distance + worldOffset.dot(right);
    const vertical = screenOffset.y * distance + worldOffset.dot(up);
    const depth = distance + worldOffset.dot(direction);
    place(direction, Math.max(depth, controls.minDistance), fit(direction).distance);
    screenOffset.set(horizontal / controls.getDistance(), vertical / controls.getDistance());
  }

  function lookPixels(dx, dy) {
    const eye = renderCamera().position.clone();
    const distance = controls.getDistance();
    spherical.setFromVector3(currentDirection());
    spherical.theta -= dx * 0.006;
    spherical.phi -= dy * 0.006;
    const direction = new Vector3().setFromSpherical(spherical.makeSafe());
    orientation = 'free';
    looking = true;
    roll = 0;
    screenOffset.set(0, 0);
    controls.target.copy(eye).addScaledVector(direction, -distance);
    controls.cursor.copy(controls.target);
    place(direction, distance, fit(direction).distance);
  }

  function update(timestamp, delta) {
    if (transition) {
      const progress = Math.min(1, Math.max(0, (timestamp - transition.start) / ORIENTATION_DURATION));
      const eased = progress * progress * (3 - 2 * progress);
      if (transition.focus) {
        const { direction, bounds, fromTarget, fromOffset, fromDistance, pointDistance } = transition.focus;
        const distance = Math.max(minOrbitDistance(pivot), bounds ? fit(direction, camera.aspect, padding, bounds).distance : pointDistance);
        controls.target.lerpVectors(fromTarget, pivot, eased);
        controls.cursor.copy(controls.target);
        screenOffset.copy(fromOffset).multiplyScalar(1 - eased);
        place(direction, fromDistance * (distance / fromDistance) ** eased, fit(direction).distance);
        if (progress >= 1) looking = false;
      } else {
        const direction = progress >= 1 ? transition.to : transition.from.clone()
          .applyQuaternion(turn.slerpQuaternions(identity, transition.rotation, eased));
        roll = transition.roll + transition.rollDelta * eased;
        const frame = fit(direction);
        place(direction, frame.distance * transition.ratio, frame.distance);
      }
      if (progress >= 1) {
        transition = null;
        syncAutoRotate();
      }
      return;
    }

    controls.update(delta);
    keepPivotOnPan();
    updateDepth();
    if (orientation !== 'free' && offset.dot(directionForView(orientation)) < 1 - 1e-7) {
      orientation = 'free';
      syncAutoRotate();
    }
  }

  function dolly(logStep) {
    if (!logStep || !Number.isFinite(logStep)) return;
    interrupt();
    if (looking && !setPivot(pivot)) {
      const direction = renderCamera().position.clone().sub(pivot);
      const distance = direction.length();
      if (!distance) return;
      direction.divideScalar(distance);
      orientation = 'free';
      looking = false;
      screenOffset.set(0, 0);
      controls.target.copy(pivot);
      controls.cursor.copy(pivot);
      place(direction, distance, fit(direction).distance);
      syncAutoRotate();
    }
    const scale = Math.exp(-Math.min(Math.abs(logStep), 4));
    if (logStep < 0) controls.dollyIn(scale);
    else controls.dollyOut(scale);
    updateDepth();
  }

  reset();
  controls.addEventListener('start', interrupt);
  return {
    reset, focus,
    reframe, update, updateBounds, selectOrientation, renderCamera, setPivot, translateCamera,
    get isOrthographic() { return isOrthographic; },
    get pivot() { return pivot; },
    toggleProjection() { isOrthographic = !isOrthographic; },
    beginManual() { interrupt(); manual = true; syncAutoRotate(); flushDamping(); },
    endManual() { manual = false; syncAutoRotate(); },
    orbitPixels(dx, dy, height) {
      orientation = 'free';
      if (looking && !setPivot(pivot)) { lookPixels(dx, dy); return; }
      const scale = 2 * Math.PI / Math.max(height, 1);
      if (dx) controls.rotateLeft(dx * scale);
      if (dy) controls.rotateUp(dy * scale);
      updateDepth();
    },
    panPixels(dx, dy) {
      const cos = Math.cos(roll);
      const sin = Math.sin(roll);
      controls.pan(dx * cos + dy * sin, dy * cos - dx * sin);
      keepPivotOnPan();
      updateDepth();
    },
    dollyPixels(amount) { dolly(amount * 0.01); },
    zoomWheel(delta, mode) {
      const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 100 : 1);
      dolly(Math.max(-160, Math.min(160, pixels)) * 0.00105);
    },
    lookPixels,
    fly(horizontal, vertical, forward, seconds, fast) {
      const rate = controls.getDistance() * seconds * (fast ? 2.4 : 0.8);
      const translation = new Vector3(0, vertical, 0).addScaledVector(RIGHT.clone().applyQuaternion(camera.quaternion), horizontal)
        .addScaledVector(currentDirection(), -forward).normalize().multiplyScalar(rate);
      if (!looking) lookPixels(0, 0);
      camera.position.add(translation);
      controls.target.add(translation);
      controls.cursor.copy(controls.target);
      controls.update(0);
      updateDepth();
    },
    rotateAround(axis, angle) {
      if (looking && !setPivot(pivot)) return;
      orientation = 'free';
      const rotated = visibleQuaternion(turn).premultiply(spin.setFromAxisAngle(axis, angle));
      const direction = SCREEN_BACK.clone().applyQuaternion(rotated);
      place(direction, controls.getDistance(), fit(direction).distance);
      // OrbitControls 会重建世界 Y 向上的姿态，保留两者之间绕视线的差值。
      rotated.premultiply(spin.copy(camera.quaternion).invert());
      roll = 2 * Math.atan2(rotated.z, rotated.w);
    },
    dispose: () => controls.removeEventListener('start', interrupt),
    get orientation() { return orientation; },
    get isTransitioning() { return transition !== null; },
    setAutoRotate(active) {
      autoRotate = active;
      if (autoRotate) {
        transition = null;
        orientation = 'free';
      }
      syncAutoRotate();
    },
  };

}
