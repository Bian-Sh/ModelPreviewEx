import {
  Color, DataTexture, DoubleSide, EquirectangularReflectionMapping, LinearFilter, Mesh,
  PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3,
} from 'three';

function createSky() {
  const width = 128;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  const skyHorizon = [149, 166, 181];
  const skyZenith = [76, 110, 151];
  const groundHorizon = [131, 133, 135];
  const groundNadir = [66, 68, 70];
  for (let row = 0; row < height; row++) {
    const altitude = Math.sin(((row + 0.5) / height - 0.5) * Math.PI);
    const edge = altitude >= 0 ? skyZenith : groundNadir;
    const horizon = altitude >= 0 ? skyHorizon : groundHorizon;
    const weight = Math.abs(altitude) ** 0.62;
    for (let column = 0; column < width; column++) {
      const offset = (row * width + column) * 4;
      for (let channel = 0; channel < 3; channel++) data[offset + channel] = Math.round(horizon[channel] + (edge[channel] - horizon[channel]) * weight);
      data[offset + 3] = 255;
    }
  }
  const sky = new DataTexture(data, width, height);
  sky.colorSpace = SRGBColorSpace;
  sky.mapping = EquirectangularReflectionMapping;
  sky.minFilter = sky.magFilter = LinearFilter;
  sky.needsUpdate = true;
  return sky;
}

export function createSceneEnvironment(scene, box) {
  const sky = createSky();
  const neutral = new Color(0x383838);
  const radius = box.getSize(new Vector3()).length() * 0.5 || 1;
  const grid = new Mesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new ShaderMaterial({
    side: DoubleSide, transparent: true, depthWrite: false,
    uniforms: { minor: { value: 1 }, major: { value: 10 }, span: { value: 1 }, floorCenter: { value: new Vector3() } },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 worldPoint;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        worldPoint = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
      varying vec3 worldPoint;
      uniform float minor;
      uniform float major;
      uniform float span;
      uniform vec3 floorCenter;
      float lines(vec2 point, float stepSize) {
        vec2 uv = point / stepSize;
        vec2 width = max(fwidth(uv), vec2(0.0001));
        vec2 grid = abs(fract(uv - 0.5) - 0.5) / width;
        return (1.0 - clamp(min(grid.x, grid.y), 0.0, 1.0)) * (1.0 - smoothstep(0.25, 0.8, max(width.x, width.y)));
      }
      void main() {
        #include <logdepthbuf_fragment>
        float fine = lines(worldPoint.xz, minor);
        float coarse = lines(worldPoint.xz, major);
        float distanceFade = 1.0 - smoothstep(0.32, 0.92, length(worldPoint.xz - floorCenter.xz) / span);
        gl_FragColor = vec4(vec3(0.02), max(fine * 0.17, coarse * 0.35) * distanceFade);
        #include <colorspace_fragment>
      }`,
  }));
  grid.renderOrder = -1;
  grid.frustumCulled = false;
  scene.add(grid);
  scene.background = sky;

  return {
    update(target, distance) {
      const span = Math.max(radius, distance) * 8;
      const step = 10 ** Math.floor(Math.log10(Math.max(distance, radius * 0.1) / 7));
      grid.position.set(target.x, Math.min(0, box.min.y) - radius * 0.001, target.z);
      grid.scale.setScalar(span);
      const uniforms = grid.material.uniforms;
      uniforms.floorCenter.value.copy(grid.position);
      uniforms.span.value = span;
      uniforms.minor.value = step;
      uniforms.major.value = step * 10;
    },
    toggleGrid() { return (grid.visible = !grid.visible); },
    toggleSky() {
      const visible = scene.background !== sky;
      scene.background = visible ? sky : neutral;
      return visible;
    },
    dispose() {
      scene.background = null;
      scene.remove(grid);
      grid.geometry.dispose();
      grid.material.dispose();
      sky.dispose();
    },
  };
}
