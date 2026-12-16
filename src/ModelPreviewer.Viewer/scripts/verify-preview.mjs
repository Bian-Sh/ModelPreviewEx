import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const [dependencyRoot, outputPath, mode, bundlePath] = process.argv.slice(2);
assert(dependencyRoot && outputPath, '必须指定验收工具目录和输出目录');
const requireTool = createRequire(join(resolve(dependencyRoot), 'package.json'));
const { MeshoptEncoder } = requireTool('meshoptimizer');
const viewer = fileURLToPath(new URL('../', import.meta.url));
const bundle = bundlePath ? resolve(bundlePath) : join(viewer, 'dist');
const output = resolve(outputPath);
const fixtures = join(output, 'fixtures');
const texturePath = 'textures/panel.png';
const supplied = ['vCube.fbx', 'slotted_disk.stl', 'portalgun.3ds', 'duck.glb', 'cube.obj'];

function pngChunk(type, bytes) {
  const content = Buffer.concat([Buffer.from(type), bytes]);
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  checksum.writeUInt32BE(crc32(content));
  return Buffer.concat([length, content, checksum]);
}

function makePng() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.from([0, 237, 118, 54, 47, 179, 149, 0, 47, 179, 149, 237, 118, 54]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0))]);
}

function glb(document, data) {
  const text = Buffer.from(JSON.stringify(document));
  const json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const binary = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + binary.length, 8);
  header.writeUInt32LE(json.length, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(binary.length);
  bin.write('BIN', 4);
  return Buffer.concat([header, json, bin, binary]);
}

const positions = Buffer.from(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]).buffer);
const texcoords = Buffer.from(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]).buffer);
const base = {
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteLength: positions.length, target: 34962 }],
  buffers: [{ byteLength: positions.length }],
  materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.86, 0.29, 0.12, 1], metallicFactor: 0 } }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
};

async function makeFixtures() {
  await mkdir(join(fixtures, 'textures'), { recursive: true });
  await mkdir(join(fixtures, 'materials'), { recursive: true });
  await Promise.all(supplied.map((name) => copyFile(join(viewer, 'public/test-models', name), join(fixtures, name))));
  await writeFile(join(fixtures, texturePath), makePng());
  await writeFile(join(fixtures, 'plain.glb'), glb(base, positions));
  if (mode === '--navigation-only') {
    const campus = structuredClone(base);
    campus.scenes[0].nodes = [0, 1];
    campus.nodes = [[-140, 0, -120], [140, 0, 120]].map((translation) => ({ mesh: 0, translation, scale: [10, 10, 10] }));
    await writeFile(join(fixtures, 'campus.glb'), glb(campus, positions));
  }
  const textured = structuredClone(base);
  textured.buffers[0] = { byteLength: positions.length + texcoords.length, uri: 'panel.bin' };
  textured.bufferViews.push({ buffer: 0, byteOffset: positions.length, byteLength: texcoords.length, target: 34962 });
  textured.accessors.push({ bufferView: 1, componentType: 5126, count: 6, type: 'VEC2' });
  textured.images = [{ uri: texturePath }];
  textured.textures = [{ source: 0 }];
  textured.materials[0].pbrMetallicRoughness = { baseColorTexture: { index: 0 }, metallicFactor: 0 };
  textured.meshes[0].primitives[0].attributes.TEXCOORD_0 = 1;
  await writeFile(join(fixtures, 'textured.gltf'), JSON.stringify(textured));
  await writeFile(join(fixtures, 'panel.bin'), Buffer.concat([positions, texcoords]));

  await MeshoptEncoder.ready;
  const compressed = MeshoptEncoder.encodeGltfBuffer(positions, 6, 12, 'ATTRIBUTES');
  const meshopt = structuredClone(base);
  meshopt.extensionsUsed = meshopt.extensionsRequired = ['EXT_meshopt_compression'];
  meshopt.buffers = [{ byteLength: compressed.length }, { byteLength: positions.length, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  meshopt.bufferViews[0].buffer = 1;
  meshopt.bufferViews[0].byteStride = 12;
  meshopt.bufferViews[0].extensions = { EXT_meshopt_compression: { buffer: 0, byteOffset: 0,
    byteLength: compressed.length, byteStride: 12, count: 6, mode: 'ATTRIBUTES' } };
  await writeFile(join(fixtures, 'meshopt.glb'), glb(meshopt, compressed));

  await writeFile(join(fixtures, 'textured.obj'), [
    'mtllib materials/panel.mtl', 'v -1 -1 0', 'v 1 -1 0', 'v 1 1 0', 'v -1 1 0',
    'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'usemtl panel', 'f 1/1 2/2 3/3 4/4', '',
  ].join('\n'));
  await writeFile(join(fixtures, 'materials/panel.mtl'), 'newmtl panel\nKd 1 1 1\nmap_Kd ../textures/panel.png\n');
  await writeFile(join(fixtures, 'ascii.stl'), 'solid panel\nfacet normal 0 0 1\nouter loop\nvertex -1 -1 0\nvertex 1 -1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid panel\n');
  await writeFile(join(fixtures, 'broken.gltf'), '{ "asset":');
}

await makeFixtures();
if (mode === '--fixtures-only') process.exit(0);

const { chromium } = requireTool('playwright');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    const isFixture = path.startsWith('/fixtures/');
    const directory = isFixture ? fixtures : bundle;
    const target = resolve(directory, isFixture ? path.slice('/fixtures/'.length) : path.slice(1));
    assert(target.startsWith(directory + sep));
    const data = await readFile(target);
    response.writeHead(200, { 'Content-Type': mime[extname(target)] ?? 'application/octet-stream' }).end(data);
  } catch { response.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
function installPreviewBridge() {
  window.previewEvents = [];
  window.chrome ??= {};
  window.chrome.webview = new EventTarget();
  window.chrome.webview.postMessage = (message) => window.previewEvents.push(message);
  window.addEventListener('pointerup', (event) => { window.lastRelease = [event.clientX, event.clientY]; }, true);
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) window.usedPointerLock = true; });
  if (new URLSearchParams(location.search).has('hold-first-frame')) {
    const schedule = window.requestAnimationFrame.bind(window);
    window.holdViewerFrames = true;
    window.requestAnimationFrame = (callback) => schedule(function waitForRelease(timestamp) {
      if (window.holdViewerFrames) schedule(waitForRelease);
      else callback(timestamp);
    });
  }
}
const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 540, height: 480 } });
await page.addInitScript(installPreviewBridge);
const exceptions = [];
const network = [];
page.on('pageerror', (error) => exceptions.push(error.message));
page.on('request', (request) => {
  if (/^https?:/.test(request.url())) network.push(request.url());
});

function pixels() {
  const source = document.querySelector('#canvas');
  const analysis = document.createElement('canvas');
  analysis.width = 144;
  analysis.height = 128;
  const context = analysis.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, analysis.width, analysis.height);
  const { data } = context.getImageData(0, 0, analysis.width, analysis.height);
  let hash = 0;
  let visible = 0;
  let transparent = 0;
  for (let index = 0; index < data.length; index += 4) {
    const column = index / 4 % analysis.width;
    const row = Math.floor(index / 4 / analysis.width);
    if (data[index + 3] === 0) transparent++;
    if (column > 17 && column < 127 && row > 27 && row < 107) {
      if (data[index + 3] > 0 && Math.abs(data[index] - data[0]) + Math.abs(data[index + 1] - data[1]) + Math.abs(data[index + 2] - data[2]) > 18) visible++;
      hash = (Math.imul(31, hash) + data[index] + (data[index + 1] << 8) + (data[index + 2] << 16)) | 0;
    }
  }
  return { visible, hash, transparent };
}

const results = [];
async function verifyPreviewReadiness() {
  const pending = new Map();
  async function hold(pattern) {
    const { promise, resolve } = Promise.withResolvers();
    pending.set(pattern, resolve);
    await page.route(pattern, async (route) => { await promise; await route.continue(); });
    return resolve;
  }
  const releaseRenderer = await hold(/\/assets\/index-[\w-]+\.js$/);
  const releaseModel = await hold('**/fixtures/textured.gltf');
  const releaseResources = await hold('**/fixtures/panel.bin');
  async function capturePhase(message, phase) {
    const loading = page.locator('#loading').filter({ hasText: message });
    await loading.waitFor();
    assert.equal(await loading.textContent(), message);
    await page.screenshot({ path: join(output, `viewer-${phase}.png`) });
  }
  try {
    await page.goto(`${origin}/index.html?mode=interactive&model=/fixtures/textured.gltf&hold-first-frame`, { waitUntil: 'commit' });
    const loading = page.locator('#loading');
    await capturePhase('正在初始化 3D 渲染器…', 'initializing');
    releaseRenderer();
    await capturePhase('正在读取模型文件…', 'loading');
    releaseModel();
    await capturePhase('正在解析模型与资源…', 'parsing');
    releaseResources();
    await capturePhase('正在渲染首帧…', 'rendering');
    assert.deepEqual(await page.evaluate(() => [window.__frames,
      window.previewEvents.some((event) => event.type === 'preview-ready')]), [0, false]);
    await page.evaluate(() => { window.holdViewerFrames = false; });
    await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-ready'));
    assert(await loading.isHidden());
    assert(await page.evaluate(() => window.__frames > 0 && window.__viewerStatus.startsWith('loaded|')));
    assert.deepEqual(await page.evaluate(() => window.previewEvents.map((event) => event.type).filter((type) => type.startsWith('preview-'))),
      ['preview-reading', 'preview-parsing', 'preview-preparing', 'preview-rendering', 'preview-ready']);
    await page.screenshot({ path: join(output, 'viewer-first-frame.png') });
  } finally {
    for (const [pattern, release] of pending) { release(); await page.unroute(pattern); }
  }
}

async function verifyHostedSwitch() {
  const { promise, resolve } = Promise.withResolvers();
  const slow = '**/fixtures/animated-fbx.fbx?rapid';
  await page.route(slow, async (route) => { await promise; await route.continue().catch(() => {}); });
  async function select(request, model) {
    await page.evaluate(({ request, model }) => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
      data: { type: model ? 'preview-open' : 'preview-clear', request, model },
    })), { request, model });
  }
  async function rendered(request) {
    await page.waitForFunction((id) => window.previewEvents.some((event) => event.type === 'preview-ready' && event.request === id), request);
    assert(await page.locator('#preview-still').isHidden());
    return (await page.evaluate(pixels)).hash;
  }
  try {
    await page.goto(`${origin}/index.html?mode=interactive&hosted=1`);
    await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-runtime-ready'));
    await page.evaluate(() => {
      window.originalCanvas = document.querySelector('#canvas');
      window.originalContext = window.originalCanvas.getContext('webgl2');
    });
    await select(1, '/fixtures/plain.glb');
    const first = await rendered(1);
    await select(2);
    await page.locator('#preview-still').waitFor({ state: 'visible' });
    await select(3, '/fixtures/animated-fbx.fbx?rapid');
    await page.locator('#loading').filter({ hasText: '正在读取模型文件' }).waitFor();
    await page.screenshot({ path: join(output, 'viewer-hot-swap-hold.png') });
    await select(4, '/fixtures/duck.glb');
    const second = await rendered(4);
    assert.notEqual(first, second);
    resolve();
    await select(5, '/fixtures/plain.glb');
    assert.equal(await rendered(5), first);
    assert.deepEqual(await page.evaluate(() => ({
      sameCanvas: window.originalCanvas === document.querySelector('#canvas'),
      sameContext: window.originalContext === document.querySelector('#canvas').getContext('webgl2'),
      initializations: window.previewEvents.filter((event) => event.type === 'preview-runtime-ready').length,
      selections: window.previewEvents.filter((event) => event.type === 'preview-ready').map((event) => event.request),
    })), { sameCanvas: true, sameContext: true, initializations: 1, selections: [1, 4, 5] });
    for (const id of [6, 8]) {
      await select(id, '/fixtures/animated-fbx.fbx');
      await rendered(id);
      assert.equal(await page.locator('#clip-select option').count(), 2);
      await select(id + 1, '/fixtures/plain.glb');
      await rendered(id + 1);
      assert.equal(await page.locator('#clip-select option').count(), 0);
    }
  } finally {
    resolve();
    await page.unroute(slow);
  }
}

async function verifyRotationLoad() {
  const pressRotate = () => page.evaluate(() => document.querySelector('#auto-rotate').click());
  const setVisible = (visible) => page.evaluate((value) => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
    data: { type: 'preview-visibility', visible: value },
  })), visible);
  const sample = (duration) => page.evaluate(async (time) => {
    const before = window.__frames;
    const started = performance.now();
    await new Promise((done) => setTimeout(done, time));
    return { frames: window.__frames - before, ms: performance.now() - started };
  }, duration);

  await pressRotate();
  await page.waitForTimeout(150);
  const rotating = await sample(1600);
  assert(rotating.frames > 8 && rotating.frames <= Math.ceil(rotating.ms * 30 / 1000) + 1, JSON.stringify(rotating));
  await setVisible(false);
  await page.waitForTimeout(100);
  assert.equal((await sample(350)).frames, 0);
  await setVisible(true);
  const before = await page.evaluate(() => window.__frames);
  await page.waitForFunction((frames) => window.__frames >= frames + 2, before);
  await pressRotate();
  await page.waitForTimeout(100);
  assert.equal((await sample(350)).frames, 0);
  console.log(`自动旋转 ${rotating.frames} 帧 / ${rotating.ms.toFixed(0)} ms，隐藏和静置均为 0 帧。`);
}

async function verifySoftwareResolution() {
  const viewports = [[591, 677, 1], [172, 480, 2.5]];
  for (const [width, height, dpi] of viewports) {
    const preview = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpi });
    try {
      await preview.addInitScript(installPreviewBridge);
      await preview.addInitScript(() => {
        window.renderedSizes = new Set();
        const schedule = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (callback) => schedule((timestamp) => {
          const before = window.__frames;
          callback(timestamp);
          if (window.__frames === before) return;
          const canvas = document.querySelector('#canvas');
          const gl = canvas.getContext('webgl2');
          window.renderedSizes.add(`${canvas.width}×${canvas.height}/${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`);
        });
      });
      await preview.goto(`${origin}/index.html?mode=interactive&hosted=1&software=1&autoRotate=true`);
      await preview.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-runtime-ready'));
      async function select(request, name) {
        await preview.evaluate(({ request, name }) => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
          data: { type: 'preview-open', request, model: `/fixtures/${name}` },
        })), { request, name });
        await preview.waitForFunction((request) => window.previewEvents.some((event) => event.type === 'preview-ready' && event.request === request), request);
      }
      const canvas = preview.locator('#canvas');
      const size = () => canvas.evaluate((element) => [element.width, element.height, element.clientWidth, element.clientHeight]);
      const frameCount = preview.locator('#viewport-frame-count');
      const backend = preview.locator('#viewport-render-backend');
      const arrow = backend.locator('.render-backend-arrow');
      const menu = preview.locator('#viewport-render-backend-menu');
      const countRequests = () => preview.evaluate(() => window.previewEvents.filter((event) => event.type === 'preview-renderer-mode').length);
      const pressRotate = () => preview.evaluate(() => document.querySelector('#auto-rotate').click());
      const waitForFrames = async (action, count = 1) => {
        const before = await preview.evaluate(() => window.__frames);
        await action();
        await preview.waitForFunction((target) => window.__frames >= target, before + count);
      };
      await select(1, 'animated-fbx.fbx');
      assert.deepEqual(await size(), [width * dpi, height * dpi, width, height]);
      assert.equal((await backend.textContent()).trim(), '软件渲染');
      assert(await backend.isVisible());
      const statusBounds = await preview.locator('#viewport-fps').boundingBox();
      const timelineBounds = await preview.locator('#animation-preview').boundingBox();
      assert(statusBounds.x >= 0 && statusBounds.x + statusBounds.width <= width);
      assert(statusBounds.y + statusBounds.height <= timelineBounds.y);
      await backend.click();
      assert.equal(await countRequests(), 0, '点击后端文字不应直接切换模式');
      assert(await menu.isVisible());
      assert.equal(await backend.getAttribute('aria-expanded'), 'true');
      const menuBounds = await menu.boundingBox();
      assert(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width);
      assert(menuBounds.y + menuBounds.height <= statusBounds.y);
      const choices = menu.getByRole('menuitemradio');
      assert.deepEqual(await choices.allTextContents(), ['硬件渲染', '软件渲染']);
      assert.equal(await choices.nth(1).getAttribute('aria-checked'), 'true');
      await preview.screenshot({ path: join(output, `viewer-backend-menu-${width}.png`) });
      await choices.nth(1).press('Escape');
      assert(await menu.isHidden());
      assert.equal(await backend.getAttribute('aria-expanded'), 'false');
      assert(await backend.evaluate((element) => element === document.activeElement));
      const arrowBounds = await arrow.boundingBox();
      const iconBounds = await arrow.locator('svg').boundingBox();
      const backendTail = await backend.evaluate((button) => {
        const text = document.createRange();
        text.selectNodeContents(button.querySelector('.render-backend-label'));
        return button.getBoundingClientRect().right - text.getBoundingClientRect().right;
      });
      assert.equal(backendTail, 12, '后端文字末端到按钮右缘应为 12 px');
      assert.equal(arrowBounds.width, 12);
      assert.equal(iconBounds.x - arrowBounds.x, 2);
      assert.equal(arrowBounds.x + arrowBounds.width - iconBounds.x - iconBounds.width, 2);
      const toolbar = await preview.locator('#view-options summary').evaluate((button) => {
        const svg = button.querySelector('svg');
        const circle = svg.querySelector('circle').getBBox();
        const arrow = svg.lastElementChild.getBBox();
        const stroke = parseFloat(getComputedStyle(svg).strokeWidth);
        return { width: button.getBoundingClientRect().width, gap: (arrow.x - circle.x - circle.width - stroke) * svg.getScreenCTM().a };
      });
      assert.equal(toolbar.width, width <= 285 ? 24 : 27, '渲染选项按钮宽度应保持不变');
      assert(toolbar.gap >= 2, '渲染选项图标与箭头之间至少留 2 px');
      console.log(`${width} px 窗格：后端按钮尾部 ${backendTail} px，渲染选项按钮 ${toolbar.width} px，图标间距 ${toolbar.gap.toFixed(1)} px。`);
      await preview.mouse.click(arrowBounds.x + arrowBounds.width / 2, arrowBounds.y + arrowBounds.height / 2);
      assert(await menu.isVisible());
      assert.equal(await countRequests(), 0, '点击箭头不应直接切换模式');
      await choices.nth(1).click();
      assert(await menu.isHidden());
      assert.equal(await countRequests(), 0);
      await backend.press('Enter');
      assert(await menu.isVisible());
      await backend.click();
      assert(await menu.isHidden());
      await backend.click();
      await preview.mouse.click(width / 2, height / 2);
      assert(await menu.isHidden());

      await preview.locator('#clip-play').click();
      await preview.waitForFunction(() => document.querySelector('#clip-time').valueAsNumber > 0.10);
      await preview.waitForFunction(() => /^(?:[1-9]\d*|<1) FPS$/.test(document.querySelector('#viewport-frame-count').textContent));
      const movingFps = await frameCount.textContent();
      await preview.screenshot({ path: join(output, `viewer-software-${width}.png`) });
      await waitForFrames(() => preview.locator('#clip-time').evaluate((track) => {
        track.value = `${Number(track.max) / 2}`;
        track.dispatchEvent(new Event('input', { bubbles: true }));
      }));
      assert.equal(await preview.locator('#clip-play').getAttribute('aria-pressed'), 'false');
      await waitForFrames(pressRotate);
      await preview.waitForFunction(() => document.querySelector('#viewport-frame-count').textContent === '渲染暂停');
      const x = Math.floor(width * 0.4);
      const y = Math.floor(height * 0.45);
      await preview.mouse.move(x, y);
      await waitForFrames(async () => {
        await preview.mouse.down({ button: 'right' });
        await preview.mouse.move(x + 15, y + 9, { steps: 3 });
        await preview.keyboard.down('w');
      }, 3);
      await preview.keyboard.up('w');
      await preview.mouse.up({ button: 'right' });
      await waitForFrames(() => preview.mouse.wheel(0, 330), 2);
      await pressRotate();
      let backendDuringSwitch = false;
      await preview.route('**/fixtures/duck.glb', async (route) => {
        try { backendDuringSwitch = await backend.isVisible(); }
        finally { await route.continue(); }
      });
      await select(2, 'duck.glb');
      assert(backendDuringSwitch, '切换模型时不应隐藏软件渲染提示');
      assert(await backend.isVisible());
      await waitForFrames(pressRotate);
      await preview.waitForFunction(() => document.querySelector('#viewport-frame-count').textContent === '渲染暂停');
      const native = `${width * dpi}×${height * dpi}`;
      assert.deepEqual(await preview.evaluate(() => [...window.renderedSizes]), [`${native}/${native}`]);
      const before = await preview.evaluate(() => window.__frames);
      await preview.waitForTimeout(300);
      assert.equal(await preview.evaluate(() => window.__frames), before);

      const resized = width + 2;
      await waitForFrames(() => preview.setViewportSize({ width: resized, height }));
      assert.deepEqual(await size(), [resized * dpi, height * dpi, resized, height]);
      const display = await preview.context().newCDPSession(preview);
      const nextDpi = dpi === 1 ? 1.25 : 2;
      const emulateDpi = (deviceScaleFactor) => display.send('Emulation.setDeviceMetricsOverride', {
        width: resized, height, deviceScaleFactor, mobile: false,
      });
      await waitForFrames(async () => {
        await emulateDpi(nextDpi);
        // CDP 仅修改 DPI 时不派发原生的窗口变化通知。
        await preview.evaluate(() => window.dispatchEvent(new Event('resize')));
      });
      assert.deepEqual(await size(), [Math.floor(resized * nextDpi), Math.floor(height * nextDpi), resized, height]);
      await pressRotate();
      await emulateDpi(dpi);
      await preview.waitForFunction((target) => document.querySelector('#canvas').width === target, resized * dpi);
      assert.deepEqual(await size(), [resized * dpi, height * dpi, resized, height]);
      if (dpi === 1) {
        await backend.click();
        await choices.nth(0).click();
      } else {
        await backend.press('ArrowDown');
        await choices.nth(1).press('ArrowUp');
        assert(await choices.nth(0).evaluate((element) => element === document.activeElement));
        await choices.nth(0).press('Enter');
      }
      assert(await backend.isDisabled());
      await backend.evaluate((button) => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      assert(await menu.isHidden());
      assert.equal(await countRequests(), 1);
      assert.equal(await preview.evaluate(() => window.previewEvents.find((event) => event.type === 'preview-renderer-mode').software), false);
      console.log(`软件预览 ${width}×${height} @ ${dpi}×：绘制和显示缓冲均为 ${native}，动画采样 ${movingFps}；重绘后随 DPI 更新。`);
    } finally { await preview.close(); }
  }
}

async function openModel(name, design = 'interactive') {
  await page.goto(`${origin}/index.html?mode=${design}&model=/fixtures/${name}`);
  const status = await page.waitForFunction(() => {
    const value = window.__viewerStatus;
    if (value?.startsWith('error|') || (value?.startsWith('loaded|') && (window.__frames > 0 || document.querySelector('#toolbar').hidden))) return value;
    return false;
  }, null, { timeout: 20000 }).then((handle) => handle.jsonValue());
  assert(status.startsWith('loaded|'), `${name}: ${status}`);
  return status;
}

async function flatStage() {
  await page.locator('#toggle-grid').click();
  await page.locator('#view-options summary').click();
  await page.locator('#toggle-sky').click();
  await page.locator('#toggle-handles').click();
  await page.locator('#view-options summary').click();
  await page.waitForTimeout(100);
}

async function verifyRelease(x, y) {
  const release = await page.evaluate(() => ({ position: window.lastRelease, locked: Boolean(window.usedPointerLock) }));
  assert.deepEqual(release, { position: [x, y], locked: false });
}

async function mouseCenter(locator) {
  const bounds = await locator.boundingBox();
  assert(bounds, '目标控件不可见');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function verifyAnimationInput() {
  const play = page.locator('#clip-play');
  const timeline = page.locator('#clip-time');
  assert.equal(await play.getAttribute('aria-pressed'), 'false');
  assert(await page.locator('#clip-select option').count() >= 2);
  const duration = Number(await timeline.getAttribute('max'));
  const track = await timeline.boundingBox();
  const thumb = { x: track.x + 7, y: track.y + track.height / 2 };
  const playButton = await mouseCenter(play);

  await page.mouse.move(195, 195);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(213, 203, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await page.waitForFunction(() => !document.pointerLockElement);

  const before = (await page.evaluate(pixels)).hash;
  await page.mouse.click(playButton.x, playButton.y);
  await page.waitForFunction(() => document.querySelector('#clip-time').valueAsNumber > 0.10);
  await page.waitForFunction(() => /^(?:[1-9]\d*|<1) FPS$/.test(document.querySelector('#viewport-frame-count').textContent), null, { timeout: 4000 });
  assert.notEqual((await page.evaluate(pixels)).hash, before);
  await page.mouse.click(playButton.x, playButton.y);
  assert.equal(await play.getAttribute('aria-pressed'), 'false');

  await page.mouse.move(thumb.x, thumb.y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.34, thumb.y, { steps: 8 });
  assert(Number(await timeline.inputValue()) > duration * 0.25, '拖动未即时更新时间');
  await page.mouse.move(track.x + track.width * 0.73, thumb.y, { steps: 8 });
  await page.mouse.up();
  const position = Number(await timeline.inputValue());
  assert(position > duration * 0.65 && position < duration * 0.8);
  await page.waitForTimeout(200);
  assert.equal(Number(await timeline.inputValue()), position);
  assert.equal(await play.getAttribute('aria-pressed'), 'false');
  await page.screenshot({ path: join(output, 'viewer-timeline.png') });
  await page.locator('#clip-select').selectOption('1');
  assert.equal(Number(await timeline.inputValue()), 0);
}

async function visiblePoint(kind, outward = false) {
  return page.evaluate(({ type, side }) => {
    const source = document.querySelector('#canvas');
    const clone = document.createElement('canvas');
    clone.width = source.clientWidth;
    clone.height = source.clientHeight;
    const context = clone.getContext('2d', { willReadFrequently: true });
    context.drawImage(source, 0, 0, clone.width, clone.height);
    const { data } = context.getImageData(0, 0, clone.width, clone.height);
    const panelAt = (column, row) => {
      const pixel = (row * clone.width + column) * 4;
      return data[pixel] > 124 && data[pixel] - data[pixel + 2] > 40 && data[pixel] > data[pixel + 1] * 1.1;
    };
    const top = type === 'ring' ? clone.height / 2 - 60 : clone.height * 0.1;
    const bottom = type === 'ring' ? clone.height / 2 + 60 : clone.height * 0.9;
    for (let row = Math.ceil(top); row < bottom; row++) {
      for (let col = Math.ceil(clone.width * 0.22); col < clone.width * 0.78; col++) {
        const pixel = (row * clone.width + col) * 4;
        const [red, green, blue] = data.slice(pixel, pixel + 3);
        if (type === 'ring' && Math.abs(col - clone.width / 2) < 60 && red < 100 && green > 85 && green < 165 && blue > 211) return { x: col, y: row };
        if (type === 'panel' && panelAt(col, row) && panelAt(col - 5, row) && panelAt(col + 5, row) &&
          panelAt(col, row - 5) && panelAt(col, row + 5) &&
          Math.hypot(col - clone.width / 2, row - clone.height / 2) > 67 &&
          (side ? col > clone.width / 2 + 40 : col < clone.width / 2 - 40)) return { x: col, y: row };
      }
    }
    return null;
  }, { type: kind, side: outward });
}

async function verifyHandleRotation() {
  const ring = await visiblePoint('ring');
  assert(ring, '未找到旋转环');
  await page.mouse.move(ring.x, ring.y);
  assert.match(await page.locator('#canvas').getAttribute('title'), /轴旋转/);
  const beforeGrip = (await page.evaluate(pixels)).hash;
  await page.mouse.down();
  let fps;
  try {
    await page.mouse.move(ring.x + 12, ring.y + 5, { steps: 3 });
    for (let step = 1; step <= 3; step++) {
      const before = await page.evaluate(() => window.__frames);
      await page.mouse.move(ring.x + 12 + step * 8, ring.y + 5 + step * 4);
      await page.waitForFunction((frames) => window.__frames > frames, before, { timeout: 3000 });
    }
    fps = await page.locator('#viewport-frame-count').textContent();
    assert.match(fps, /^(?:[1-9]\d*|<1) FPS$/, '旋转手柄已经出帧，应显示实际 FPS');
    await page.screenshot({ path: join(output, 'viewer-handle-fps.png') });
  } finally { await page.mouse.up(); }
  await verifyRelease(ring.x + 36, ring.y + 17);
  await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'pivot' && event.kind.startsWith('axis-')));
  assert.notEqual((await page.evaluate(pixels)).hash, beforeGrip);
  await page.waitForFunction(() => document.querySelector('#viewport-frame-count').textContent === '渲染暂停');
  const settled = await page.evaluate(() => window.__frames);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__frames), settled);
  console.log(`旋转手柄拖动显示 ${fps}，放开后停止重绘并显示渲染暂停。`);
}

async function verifyHostedRotation() {
  await page.goto(`${origin}/index.html?mode=interactive&hosted=1`);
  await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-runtime-ready'));
  await page.evaluate(() => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
    data: { type: 'preview-open', request: 1, model: '/fixtures/plain.glb' },
  })));
  await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-ready'));
  const ring = await visiblePoint('ring');
  assert(ring, '未找到旋转环');
  await page.mouse.move(ring.x, ring.y);
  assert.match(await page.locator('#canvas').getAttribute('title'), /轴旋转/);
  await page.mouse.down();
  try {
    const frames = await page.evaluate(() => window.__frames);
    await page.mouse.move(ring.x + 14, ring.y + 9);
    await page.waitForFunction((before) => window.__frames > before, frames);
    const firstAngle = (await page.evaluate(pixels)).hash;
    for (const [x, y] of [[21, 13], [28, 17], [35, 21]]) {
      const before = await page.evaluate(() => window.__frames);
      await page.mouse.move(ring.x + x, ring.y + y);
      await page.waitForFunction((count) => window.__frames > count, before, { timeout: 2000 });
    }
    assert.notEqual((await page.evaluate(pixels)).hash, firstAngle, '宿主没有应答，旋转环仍应继续旋转');
    const { request, gesture } = await page.evaluate(() => window.previewEvents.find((event) => event.type === 'preview-rotation-cursor-begin'));
    await page.evaluate(({ request, gesture }) => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
      data: { type: 'preview-rotation-cursor-ready', request, gesture },
    })), { request, gesture });
    const first = await page.waitForFunction(() => window.previewEvents.find((event) => event.type === 'preview-rotation-cursor-move')).then((value) => value.jsonValue());
    assert.deepEqual([first.request, first.gesture, first.dx, first.dy], [1, gesture, 1, 1]);
    const settled = (await page.evaluate(pixels)).hash;
    await page.mouse.move(519, 412);
    await page.waitForFunction(() => window.previewEvents.filter((event) => event.type === 'preview-rotation-cursor-move').length === 2);
    assert.equal((await page.evaluate(pixels)).hash, settled, '回绕后的浏览器坐标不能传给旋转环');
    const before = await page.evaluate(() => window.__frames);
    await page.evaluate(({ request, gesture }) => window.chrome.webview.dispatchEvent(new MessageEvent('message', {
      data: { type: 'preview-rotation-cursor-delta', request, gesture, dx: 29, dy: 12 },
    })), first);
    await page.waitForFunction((count) => window.__frames > count, before);
    assert.notEqual((await page.evaluate(pixels)).hash, settled);
  } finally { await page.mouse.up(); }
  await verifyRelease(519, 412);
  const lifecycle = await page.evaluate(() => window.previewEvents.filter((event) => event.type.startsWith('preview-rotation-')));
  assert.deepEqual(lifecycle.map(({ type, gesture }) => [type, gesture]),
    [['preview-rotation-cursor-begin', 1], ['preview-rotation-cursor-move', 1], ['preview-rotation-cursor-move', 1], ['preview-rotation-cursor-end', 1]]);
  await page.mouse.move(150, 245);
  assert.equal(await page.locator('#canvas').getAttribute('title') ?? '', '');
  await page.mouse.down();
  await page.mouse.move(105, 276, { steps: 4 });
  await page.mouse.up();
  await verifyRelease(105, 276);
  assert.equal(await page.evaluate(() => window.previewEvents.filter((event) => event.type === 'preview-rotation-cursor-begin').length), 1);
  console.log('宿主不回复时旋转环连续转动；确认后接管回绕、忽略光标跳量，松手不复位。');
}

async function verifyScaleAxisDrag() {
  await openModel('plain.glb');
  await page.locator('#view-angles').click();
  await page.locator('[data-view="front"]').click();
  await page.waitForTimeout(350);
  await page.locator('[data-tool="scale"]').click();
  function selectedCapAt(y) {
    const canvas = document.querySelector('#canvas');
    const sample = document.createElement('canvas');
    sample.width = 12;
    sample.height = 10;
    const context = sample.getContext('2d');
    context.drawImage(canvas, canvas.width / 2 - 6, y - 5, 12, 10, 0, 0, 12, 10);
    const { data } = context.getImageData(0, 0, 12, 10);
    let yellow = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r > 150 && g > 130 && b < 130 && r - b > 65 && g - b > 55) yellow++;
    }
    return yellow > 38;
  }
  await page.mouse.move(270, 182);
  assert.equal(await page.locator('#canvas').getAttribute('title'), 'Y 轴缩放');
  await page.mouse.down();
  try {
    await page.mouse.move(276, 145, { steps: 5 });
    await page.waitForFunction(selectedCapAt, 145);
    await page.screenshot({ path: join(output, 'viewer-scale-axis-extended.png') });
    await page.mouse.move(276, 211, { steps: 5 });
    await page.waitForFunction(selectedCapAt, 211);
    await page.screenshot({ path: join(output, 'viewer-scale-axis-shortened.png') });
  } finally { await page.mouse.up(); }
  await verifyRelease(276, 211);
  await page.waitForFunction(selectedCapAt, 182);
  console.log('单轴缩放方块在屏幕上跟随拖动，松开后恢复原长度。');
}

function orangePixels(left = false) {
  const source = document.querySelector('#canvas');
  const analysis = document.createElement('canvas');
  const width = analysis.width = source.clientWidth;
  const height = analysis.height = source.clientHeight;
  const ctx = analysis.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  let x = 0, y = 0, count = 0;
  for (let row = 0; row < height; row++) for (let col = 0; col < (left ? width / 2 : width); col++) {
    const index = (row * width + col) * 4;
    if (data[index] - data[index + 1] < 20 || data[index] - data[index + 2] < 35) continue;
    x += col;
    y += row;
    count++;
  }
  return { x: x / count, y: y / count, count };
}

async function verifyNavigation() {
  await page.goto(`${origin}/index.html?mode=interactive&hosted=1`);
  async function select(name, request) {
    await page.evaluate((data) => window.chrome.webview.dispatchEvent(new MessageEvent('message', { data })), {
      type: 'preview-open', request, model: `/fixtures/${name}`,
    });
    await page.waitForFunction((id) => window.previewEvents.some((event) => event.type === 'preview-ready' && event.request === id), request);
    await flatStage();
  }
  const pivot = (kind) => page.waitForFunction((choice) => window.previewEvents.findLast((event) => event.type === 'pivot' && event.kind === choice), kind).then((value) => value.jsonValue());
  const bridge = (data) => page.evaluate((data) => window.chrome.webview.dispatchEvent(new MessageEvent('message', { data })), data);
  await select('campus.glb', 1);
  await page.locator('#view-angles').click();
  await page.locator('[data-view="front"]').click();
  await page.waitForTimeout(410);
  const overview = await page.evaluate(orangePixels, true);
  assert(overview.count > 100, '全场取景应显示左侧模型像素');
  await page.screenshot({ path: join(output, 'navigation-overview.png') });
  await page.mouse.click(overview.x, overview.y);
  assert.equal((await pivot('surface')).point[2], -120);
  await page.mouse.dblclick(overview.x, overview.y);
  const centroid = (await pivot('centroid')).point;
  assert(centroid.every((value) => Math.abs(value) < 1e-6));
  await page.mouse.click(overview.x, overview.y);
  await page.waitForFunction(() => window.previewEvents.filter((event) => event.kind === 'surface').length === 2);
  for (let count = 0; count < 18; count++) await page.mouse.wheel(0, -120);
  await page.waitForTimeout(180);
  const near = await page.evaluate(orangePixels, true);
  assert(near.count > overview.count * 6, `滚轮应跨过全场包围盒靠近左侧模型 (${near.count}/${overview.count})`);
  await page.mouse.move(near.x, near.y);
  await page.keyboard.press('f');
  assert.deepEqual((await pivot('focus-object')).point, [-140, 0, -120]);
  await page.waitForTimeout(410);
  const focused = await page.evaluate(orangePixels);
  assert(focused.count > overview.count * 20 && Math.abs(focused.x - 270) < 35, 'F 应把局部模型放在视野中央');
  await page.screenshot({ path: join(output, 'navigation-focused.png') });
  await page.mouse.move(10, 455);
  await page.keyboard.press('f');
  assert.deepEqual((await pivot('focus-scene')).point, [0, 0, 0]);
  await page.waitForTimeout(410);
  assert((await page.evaluate(orangePixels, true)).count < focused.count / 10);

  await select('plain.glb', 2);
  const panel = await page.evaluate(orangePixels);
  assert(panel.count > 100);
  await page.locator('#canvas').focus();
  await page.mouse.move(panel.x, panel.y);
  await page.keyboard.press('f');
  assert.equal((await pivot('focus-point')).point[2], 0);
  await page.waitForTimeout(410);
  await page.locator('#reset-view').click();
  await page.waitForTimeout(150);
  await page.mouse.move(275, 235);
  await page.keyboard.down('AltLeft');
  await page.mouse.down({ button: 'right' });
  try {
    const gesture = await page.waitForFunction(() => window.previewEvents.find((event) => event.type === 'preview-dolly-cursor-begin')).then((value) => value.jsonValue());
    const { request, gesture: id } = gesture;
    const previous = (await page.evaluate(pixels)).hash;
    await page.mouse.move(340, 235);
    await page.waitForTimeout(80);
    assert.equal((await page.evaluate(pixels)).hash, previous, '横向拖动不能变焦');
    const fallbackFrames = await page.evaluate(() => window.__frames);
    await page.mouse.move(340, 260);
    await page.waitForFunction((prior) => window.__frames > prior, fallbackFrames);
    assert.notEqual((await page.evaluate(pixels)).hash, previous, '宿主未接管时应可纵向拖动');
    await bridge({ type: 'preview-rotation-cursor-ready', request, gesture: id });
    await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'preview-rotation-cursor-move'));
    const settled = (await page.evaluate(pixels)).hash;
    await page.mouse.move(340, 420);
    await page.waitForFunction(() => window.previewEvents.filter((event) => event.type === 'preview-rotation-cursor-move').length >= 2);
    assert.equal((await page.evaluate(pixels)).hash, settled, '浏览器坐标的回绕跳量不能缩放');
    const before = await page.evaluate(() => window.__frames);
    await bridge({ type: 'preview-rotation-cursor-delta', request, gesture: id, dx: 0, dy: 30 });
    await page.waitForFunction((frames) => window.__frames > frames, before);
    assert.notEqual((await page.evaluate(pixels)).hash, settled);
  } finally {
    await page.keyboard.up('AltLeft');
    await page.mouse.up({ button: 'right' });
  }
  assert(await page.evaluate(() => window.previewEvents.some((event) => event.type === 'preview-rotation-cursor-end')));
  await verifyRelease(340, 420);

  const toggle = page.locator('#help-toggle');
  const help = page.locator('#help-panel');
  const link = help.getByRole('link', { name: '项目主页' });
  await toggle.hover();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await link.hover();
  assert(await help.isVisible());
  await page.mouse.move(450, 360);
  assert(await help.isHidden());
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert(await help.isVisible());
  const guide = await help.innerText();
  assert.match(guide, /单击模型[\s\S]*表面命中点设为 Pivot[\s\S]*双击模型[\s\S]*几何质心设为 Pivot/);
  assert.match(guide, /按住右键[\s\S]*透视[\s\S]*W\/S 前后[\s\S]*A\/D 左右[\s\S]*Q 下降[\s\S]*E 上升/);
  const version = await page.locator('#product-version').textContent();
  assert.equal(version, process.env.EXPECTED_PRODUCT_VERSION ?? '开发版');
  await page.screenshot({ path: join(output, 'navigation-help-540.png') });
  await page.keyboard.press('Tab');
  assert(await link.evaluate((element) => document.activeElement === element));
  const project = 'https://github.com/Bian-Sh/ModelPreviewEx';
  await page.context().route(project, (route) => route.fulfill({ body: 'ModelPreviewEx' }));
  const url = page.url();
  const [opened] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('Enter')]);
  await opened.waitForURL(project);
  await opened.close();
  assert.equal(page.url(), url);
  await link.focus();
  await page.keyboard.press('Escape');
  assert(await help.isHidden());
  await page.setViewportSize({ width: 172, height: 420 });
  await toggle.click();
  const layout = await help.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const about = element.querySelector('.about-details').getBoundingClientRect();
    return { right: rect.right, bottom: rect.bottom, aboutBottom: about.bottom, clipped: element.scrollWidth > element.clientWidth };
  });
  assert(layout.right <= 172 && layout.bottom <= 420 && layout.aboutBottom <= layout.bottom && !layout.clipped);
  await page.screenshot({ path: join(output, 'navigation-help-172.png') });
  await page.setViewportSize({ width: 225, height: 195 });
  const compact = await help.evaluate((element) => ({
    bottom: element.getBoundingClientRect().bottom, scrolls: element.scrollHeight > element.clientHeight,
  }));
  assert(compact.bottom <= 195 && compact.scrolls, '较矮的窗格应在面板内滚动，而不是裁掉关于区');
  await link.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(output, 'navigation-help-short.png') });
  assert.deepEqual(exceptions, []);
  await writeFile(join(output, 'navigation-results.json'), JSON.stringify({ overview, near, focused, version, layout, cursorBridge: 'passed', project }, null, 2));
  console.log('分散模型和合并网格聚焦、表面/质心 Pivot、滚轮和右拖、帮助与关于：通过');
}

async function verifyViewer() {
  await verifyPreviewReadiness();
  await verifyHostedSwitch();
  await verifyRotationLoad();
  await verifySoftwareResolution();
  const formats = ['plain.glb', 'duck.glb', 'meshopt.glb', 'textured.gltf', 'vCube.fbx', 'animated-fbx.fbx',
    'textured.obj', 'ascii.stl', 'slotted_disk.stl', 'portalgun.3ds'];
  for (const name of mode === '--interactions-only' ? [] : formats) {
    network.length = 0;
    const status = await openModel(name);
    await flatStage();
    const image = await page.evaluate(pixels);
    assert(image.visible > 90, `${name}: insufficient model pixels ${image.visible}`);
    if (name === 'textured.gltf') assert(network.some((url) => url.endsWith('/panel.bin')) && network.some((url) => url.endsWith(texturePath)));
    if (name === 'textured.obj') assert(network.some((url) => url.endsWith('/panel.mtl')) && network.some((url) => url.endsWith(texturePath)));
    if (name === 'duck.glb') assert(network.some((url) => url.includes('/draco/')));
    if (name === 'animated-fbx.fbx') {
      assert(!status.endsWith('animations=0'));
      await verifyAnimationInput();
    }
    assert(network.every((url) => url.startsWith(origin)));
    results.push({ name, status, visible: image.visible });
    console.log(`${name}: ${image.visible} model pixels; ${status}`);
  }

  await openModel('duck.glb');
  await page.screenshot({ path: join(output, 'viewer-540.png') });
  assert(await page.locator('#animation-preview').isHidden());
  assert.equal(await page.locator('#framing').count(), 0);
  const sky = await page.evaluate(pixels);
  await flatStage();
  const original = await page.evaluate(pixels);
  assert.notEqual(original.hash, sky.hash);
  await page.locator('#view-options summary').click();
  assert.equal(await page.getByText('取景留白', { exact: true }).count(), 0);
  await page.locator('#view-options summary').click();
  await page.locator('#reset-view').click();
  await page.waitForTimeout(100);
  const beforeWheel = (await page.evaluate(pixels)).visible;
  await page.mouse.move(260, 235);
  await page.mouse.wheel(0, 360);
  await page.waitForTimeout(120);
  assert((await page.evaluate(pixels)).visible < beforeWheel);
  const beforeAltDolly = (await page.evaluate(pixels)).visible;
  await page.keyboard.down('Alt');
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(260, 315, { steps: 2 });
  await page.waitForTimeout(120);
  assert((await page.evaluate(pixels)).visible < beforeAltDolly);
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Alt');
  await verifyRelease(260, 315);
  await page.locator('#view-angles').click();
  await page.locator('[data-view="right"]').click();
  await page.waitForTimeout(350);
  assert.equal(await page.locator('[data-view="right"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#projection span').textContent(), 'Right');
  const gizmo = await page.locator('#orientation-surface').boundingBox();
  await page.mouse.move(gizmo.x + gizmo.width / 2, gizmo.y + gizmo.height / 2);
  assert.equal(await page.locator('#canvas').getAttribute('title'), '切换透视／正交');
  await page.mouse.click(gizmo.x + gizmo.width / 2, gizmo.y + gizmo.height / 2);
  await page.waitForFunction(() => document.querySelector('#projection').getAttribute('aria-pressed') === 'true');
  assert.equal(await page.locator('#projection').getAttribute('aria-pressed'), 'true');
  await page.mouse.move(250, 245);
  const beforePan = (await page.evaluate(pixels)).hash;
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(284, 250, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  await verifyRelease(284, 250);
  await page.waitForTimeout(120);
  assert.notEqual((await page.evaluate(pixels)).hash, beforePan);
  const beforeRotate = (await page.evaluate(pixels)).hash;
  await page.mouse.move(145, 225);
  await page.mouse.down();
  await page.mouse.move(194, 197, { steps: 4 });
  await page.mouse.up();
  await verifyRelease(194, 197);
  await page.waitForTimeout(160);
  assert.notEqual((await page.evaluate(pixels)).hash, beforeRotate);
  await page.locator('#view-options summary').click();
  await page.locator('#auto-rotate').click();
  const beforeSpin = (await page.evaluate(pixels)).hash;
  await page.waitForTimeout(280);
  assert.notEqual((await page.evaluate(pixels)).hash, beforeSpin);
  await page.locator('#auto-rotate').click();
  await page.locator('#view-options summary').click();
  await page.locator('#reset-view').click();
  await page.locator('#view-options summary').click();
  for (const mode of ['wireframe', 'normals', 'solid', 'textured']) {
    await page.locator(`[data-mode="${mode}"]`).click();
    assert.equal(await page.locator(`[data-mode="${mode}"]`).getAttribute('aria-pressed'), 'true');
  }
  await page.locator('#view-options summary').click();
  await page.locator('#toggle-light').click();
  assert.equal(await page.locator('#toggle-light').getAttribute('aria-pressed'), 'false');
  await page.locator('#toggle-light').click();

  await openModel('plain.glb');
  const first = await visiblePoint('panel');
  const second = await visiblePoint('panel', true);
  assert(first && second, 'visible surface points not found');
  await page.mouse.click(first.x, first.y);
  await page.waitForFunction(() => window.previewEvents.some((event) => event.type === 'pivot' && event.kind === 'surface'), null, { timeout: 5000 });
  await page.mouse.dblclick(second.x, second.y);
  const center = await page.waitForFunction(() => window.previewEvents.find((event) => event.type === 'pivot' && event.kind === 'centroid')).then((handle) => handle.jsonValue());
  assert(center.point.every((value) => Math.abs(value) < 1e-6));
  await page.screenshot({ path: join(output, 'viewer-pivot.png') });
  await verifyHandleRotation();

  await page.locator('#reset-view').click();
  await page.locator('#view-angles').click();
  await page.locator('[data-view="front"]').click();
  await page.waitForTimeout(340);
  await page.locator('[data-tool="move"]').click();
  assert.equal(await page.locator('[data-tool][aria-pressed="true"]').count(), 1);
  await page.screenshot({ path: join(output, 'viewer-move.png') });
  await page.mouse.move(315, 240);
  assert.equal(await page.locator('#canvas').getAttribute('title'), 'X 轴平移');
  const beforeMove = (await page.evaluate(pixels)).hash;
  await page.mouse.down();
  await page.mouse.move(343, 240, { steps: 5 });
  await page.mouse.up();
  await verifyRelease(343, 240);
  assert.notEqual((await page.evaluate(pixels)).hash, beforeMove);

  await page.locator('#reset-view').click();
  await page.locator('#canvas').focus();
  await page.keyboard.press('r');
  assert.equal(await page.locator('[data-tool="scale"]').getAttribute('aria-pressed'), 'true');
  await page.screenshot({ path: join(output, 'viewer-scale.png') });
  await page.mouse.move(270, 240);
  assert.equal(await page.locator('#canvas').getAttribute('title'), '等比缩放');
  const beforeScale = (await page.evaluate(pixels)).hash;
  await page.mouse.down();
  await page.mouse.move(270, 276, { steps: 5 });
  await page.mouse.up();
  await verifyRelease(270, 276);
  assert.notEqual((await page.evaluate(pixels)).hash, beforeScale);
  await page.keyboard.press('e');
  assert.equal(await page.locator('[data-tool="rotate"]').getAttribute('aria-pressed'), 'true');

  await page.locator('#view-options summary').click();
  const menu = await page.locator('.render-panel').boundingBox();
  const menuRows = await page.locator('.render-panel button').evaluateAll((buttons) => buttons.map((button) => {
    const bounds = button.getBoundingClientRect();
    return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, scrollWidth: button.scrollWidth };
  }));
  assert(menuRows.length === 7 && menuRows.every((row, index) => row.width > 90 && row.width >= row.scrollWidth &&
    row.x >= menu.x && row.y >= menu.y && row.height >= 25 && (!index || row.y >= menuRows[index - 1].y + menuRows[index - 1].height)));
  await page.screenshot({ path: join(output, 'viewer-render-menu.png') });

  await verifyHostedRotation();
  await verifyScaleAxisDrag();
  await openModel('animated-fbx.fbx');
  if (mode === '--interactions-only') await verifyAnimationInput();
  await page.locator('#clip-select').selectOption('0');
  await page.setViewportSize({ width: 172, height: 420 });
  await page.waitForTimeout(140);
  const bounds = await page.locator('#animation-preview').boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 172);
  const fpsBounds = await page.locator('#viewport-fps').boundingBox();
  assert(fpsBounds.y + fpsBounds.height < bounds.y);
  assert(await page.locator('#animation-preview output').evaluate((field) => field.scrollWidth <= field.clientWidth));
  assert((await page.evaluate(pixels)).visible > 90);
  await page.screenshot({ path: join(output, 'viewer-172.png') });

  await page.evaluate(() => {
    const context = document.querySelector('#canvas').getContext('webgl2');
    window.previewContextTest = context.getExtension('WEBGL_lose_context');
    window.previewContextTest.loseContext();
  });
  await page.waitForFunction(() => document.querySelector('#error').textContent.includes('等待恢复'));
  await page.evaluate(() => window.previewContextTest.restoreContext());
  await page.waitForFunction(() => !document.querySelector('#error').textContent);
  await page.waitForTimeout(200);
  assert((await page.evaluate(pixels)).visible > 90);

  await page.setViewportSize({ width: 256, height: 256 });
  await openModel('duck.glb', 'thumbnail');
  assert((await page.evaluate(pixels)).transparent > 1000);
  await page.screenshot({ path: join(output, 'thumbnail-256.png'), omitBackground: true });
  await page.goto(`${origin}/index.html?mode=interactive&model=/fixtures/broken.gltf`);
  await page.waitForFunction(() => window.__viewerStatus?.startsWith('error|'));
  assert(await page.locator('#loading').isHidden());
  assert(await page.locator('#error').isVisible());
  assert.deepEqual(exceptions, []);
  console.log('Scene View, clips, Pivot, cursor wrapping, WebGL restoration, thumbnails, and malformed model: passed');
  if (mode !== '--interactions-only') await writeFile(join(output, 'browser-results.json'), JSON.stringify({ models: results, ui: 'passed', previewReadiness: 'passed', hotSwap: 'passed', clips: 'passed', pivot: 'passed', cursorWrap: 'passed', webglRestoration: 'passed', thumbnail: 'passed', malformed: 'passed' }, null, 2));
}

try {
  if (mode === '--navigation-only') {
    await verifyNavigation();
  } else if (mode === '--cursor-only') {
    await verifyHostedRotation();
    await verifyScaleAxisDrag();
    assert.deepEqual(exceptions, []);
  } else if (mode === '--render-quality-only') {
    await openModel('plain.glb');
    await verifyHandleRotation();
    await verifySoftwareResolution();
  } else await verifyViewer();
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
