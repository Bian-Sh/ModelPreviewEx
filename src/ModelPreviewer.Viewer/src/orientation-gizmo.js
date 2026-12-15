import {
  AmbientLight, BoxGeometry, CanvasTexture, Color, ConeGeometry, DirectionalLight, Group,
  MathUtils, Mesh, MeshLambertMaterial, OrthographicCamera, PerspectiveCamera, Raycaster,
  Scene, Sprite, SpriteMaterial, Vector2, Vector3,
} from 'three';
import { VIEW_AXES } from './orientation.js';

const CUBE = VIEW_AXES.length;
const NEUTRAL = 0xd5d5d5;
const WHITE = new Color(0xffffff);

function axisLabel(text) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d');
  context.fillStyle = '#f3f3f3';
  context.font = '35px system-ui';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text.toLowerCase(), 24, 24);
  return new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), transparent: true, alphaTest: 0.12, depthWrite: false }));
}

export function createOrientationGizmo({ canvas, container, view, onChange }) {
  const widget = container.querySelector('#orientation');
  const surface = widget.querySelector('#orientation-surface');
  const projection = widget.querySelector('#projection');
  const projectionText = projection.querySelector('span');
  const angles = widget.querySelector('#view-angles');
  const picker = widget.querySelector('#angle-options');
  const buttons = [...picker.querySelectorAll('[data-view]')];
  const scene = new Scene();
  const root = new Group();
  const key = new DirectionalLight(0xffffff, 1.5);
  key.position.set(-0.42, 0.70, 0.58);
  scene.add(root, new AmbientLight(0xffffff, 1.8), key);
  const ortho = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 4);
  const persp = new PerspectiveCamera(MathUtils.radToDeg(2 * Math.atan(0.5 / 1.62)), 1, 0.1, 4);
  for (const camera of [ortho, persp]) { camera.position.z = 1.62; camera.updateMatrixWorld(); }
  const ray = new Raycaster();
  const position = new Vector2();
  const events = new AbortController();
  const listen = (element, event, handler, capture = false) => {
    element.addEventListener(event, handler, { signal: events.signal, capture });
  };

  const cubeMaterial = new MeshLambertMaterial({ color: NEUTRAL });
  const cube = new Mesh(new BoxGeometry(0.13, 0.13, 0.13), cubeMaterial);
  root.add(cube);
  const targets = [cube];
  const arms = [];
  const cone = new ConeGeometry(0.07, 0.23, 16);
  const up = new Vector3(0, 1, 0);
  for (const [index, axis] of VIEW_AXES.entries()) {
    const direction = new Vector3(...axis.point);
    const material = new MeshLambertMaterial({ color: axis.color ?? NEUTRAL, transparent: true });
    const mesh = new Mesh(cone, material);
    mesh.position.copy(direction).multiplyScalar(0.195);
    mesh.quaternion.setFromUnitVectors(up, direction.clone().negate());
    mesh.userData.axis = index;
    root.add(mesh);
    targets.push(mesh);
    const label = axis.color ? axisLabel(axis.axis) : null;
    if (label) {
      label.position.copy(direction).multiplyScalar(0.40);
      label.scale.setScalar(0.155);
      root.add(label);
    }
    arms.push({ mesh, direction, label });
  }

  let hover = null;
  let pressed = null;
  let display;
  const axisInView = new Vector3();

  function togglePicker(open) {
    picker.hidden = !open;
    angles.setAttribute('aria-expanded', String(open));
    if (open) buttons.find((button) => button.dataset.view === view.orientation)?.focus();
  }

  function hit(event) {
    const bounds = surface.getBoundingClientRect();
    if (!bounds.width || event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) return null;
    position.set(2 * (event.clientX - bounds.left) / bounds.width - 1,
      1 - 2 * (event.clientY - bounds.top) / bounds.height);
    root.updateMatrixWorld(true);
    ray.setFromCamera(position, view.isOrthographic ? ortho : persp);
    const closest = ray.intersectObjects(targets, false).find(({ object }) => object.visible);
    if (!closest) return null;
    return closest.object === cube ? CUBE : closest.object.userData.axis;
  }

  function setHover(index) {
    if (hover === index) return;
    hover = index;
    canvas.style.cursor = index === null ? '' : 'pointer';
    canvas.title = index === null ? '' : index === CUBE ? '切换透视／正交' : VIEW_AXES[index].label;
    cubeMaterial.color.set(NEUTRAL).lerp(WHITE, index === CUBE ? 0.5 : 0);
    for (const [face, axis] of VIEW_AXES.entries()) {
      arms[face].mesh.material.color.set(axis.color ?? NEUTRAL).lerp(WHITE, face === index ? 0.5 : 0);
    }
    onChange();
  }

  listen(canvas, 'pointermove', (event) => {
    if (pressed || event.buttons === 0) setHover(hit(event));
    if (hover !== null || pressed) event.stopImmediatePropagation();
  }, true);
  listen(canvas, 'pointerleave', () => setHover(null));
  listen(canvas, 'pointerdown', (event) => {
    if ((event.button !== 0 && event.button !== 2) || pressed) return;
    const index = hit(event);
    if (index === null) return;
    if (event.button === 2) {
      togglePicker(true);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    pressed = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  listen(canvas, 'pointerup', (event) => {
    if (pressed?.pointer !== event.pointerId) return;
    const index = hit(event);
    if (index === pressed.index && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 6) {
      if (index === CUBE) view.toggleProjection();
      else view.selectOrientation(VIEW_AXES[index].name);
      togglePicker(false);
      onChange();
    }
    pressed = null;
    event.stopImmediatePropagation();
  }, true);
  listen(canvas, 'lostpointercapture', (event) => { if (pressed?.pointer === event.pointerId) pressed = null; });
  listen(container, 'pointerdown', (event) => { if (!widget.contains(event.target)) togglePicker(false); }, true);
  listen(projection, 'click', () => { view.toggleProjection(); onChange(); });
  listen(projection, 'contextmenu', (event) => { event.preventDefault(); togglePicker(true); });
  listen(angles, 'click', () => togglePicker(picker.hidden));
  listen(widget, 'keydown', (event) => {
    if (event.key === 'Escape' && !picker.hidden) { togglePicker(false); angles.focus(); }
    if (event.key === 'ArrowDown' && picker.hidden) { event.preventDefault(); togglePicker(true); }
  });
  for (const button of buttons) listen(button, 'click', () => {
    view.selectOrientation(button.dataset.view);
    togglePicker(false);
    angles.focus();
    onChange();
  });

  widget.hidden = false;
  return {
    render(renderer, viewerCamera) {
      const text = view.orientation === 'free' ? (view.isOrthographic ? 'Iso' : 'Persp') :
        view.orientation[0].toUpperCase() + view.orientation.slice(1);
      if (display !== text || projection.getAttribute('aria-pressed') !== String(view.isOrthographic)) {
        display = text;
        projectionText.textContent = text;
        projection.setAttribute('aria-pressed', String(view.isOrthographic));
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view.orientation));
      }
      const { offsetWidth: width, offsetHeight: height } = surface;
      if (!width || !height) return;
      root.quaternion.copy(viewerCamera.quaternion).invert();
      for (const { mesh, direction, label } of arms) {
        const axial = Math.abs(axisInView.copy(direction).applyQuaternion(root.quaternion).z);
        const alpha = MathUtils.clamp((0.965 - axial) * 13, 0, 1);
        mesh.visible = alpha > 0.05;
        mesh.material.opacity = alpha;
        if (label) { label.visible = mesh.visible; label.material.opacity = alpha; }
      }
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.setViewport(widget.offsetLeft, container.clientHeight - widget.offsetTop - height, width, height);
      renderer.render(scene, view.isOrthographic ? ortho : persp);
      renderer.setViewport(0, 0, container.clientWidth || 1, container.clientHeight || 1);
      renderer.autoClear = autoClear;
    },
    dispose() {
      events.abort();
      widget.hidden = true;
      canvas.style.cursor = '';
      canvas.title = '';
      const resources = new Set();
      root.traverse((object) => {
        if (object.geometry && !object.isSprite) resources.add(object.geometry);
        for (const material of [object.material].flat().filter(Boolean)) {
          resources.add(material);
          if (material.map) resources.add(material.map);
        }
      });
      for (const resource of resources) resource.dispose();
    },
  };
}
