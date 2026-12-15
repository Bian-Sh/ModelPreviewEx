// Verifies loadModel passes the model's URL to the loader WITHOUT double-path
// resolution (the regression where setPath(base) + full URL produced '/a//a/x').
import { loadModel } from '../src/model-loader.js';

// three's FileLoader dispatches ProgressEvent while reading the fetch body and
// uses global fetch; Node lacks ProgressEvent, so polyfill it minimally.
const origProgressEvent = globalThis.ProgressEvent;
globalThis.ProgressEvent = class ProgressEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.lengthComputable = !!init.lengthComputable;
    this.loaded = init.loaded || 0;
    this.total = init.total || 0;
  }
};

const origFetch = globalThis.fetch;
let fetched;

beforeEach(() => {
  fetched = [];
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    fetched.push(url);
    // Minimal body; loaders will fail to parse it, but the request URL is what
    // we care about. fetch has already been called by the time parsing runs.
    return new Response(new Uint8Array([0]), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    });
  };
});

afterAll(() => {
  globalThis.ProgressEvent = origProgressEvent;
  globalThis.fetch = origFetch;
});

const cases = [
  ['cube.obj', 'http://h/test-models/cube.obj'],
  ['slotted_disk.stl', 'http://h/test-models/slotted_disk.stl'],
  ['duck.glb', 'http://h/test-models/duck.glb'],
  ['nurbs.fbx', 'http://h/deep/path/nurbs.fbx'],
  ['portalgun.3ds', 'http://h/x/portalgun.3ds'],
];

for (const [file, url] of cases) {
  test(`loadModel fetches ${url} (no double-path)`, async () => {
    await loadModel(url).catch(() => {}); // parse fails on the dummy body; URL is recorded first
    // With the regression (setPath(base) + full URL), FileLoader fetched
    // base+url, so this exact URL would NOT be in the list.
    expect(fetched).toContain(url);
  });
}

test('主文件流结束后才报告解析阶段', async () => {
  const fetchedBody = Promise.withResolvers();
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'));
      fetchedBody.resolve(() => controller.close());
    },
  }));
  const phases = [];
  const model = loadModel('http://h/model.obj', { onParse: () => phases.push('parse') });
  const closeBody = await fetchedBody.promise;
  const whileReading = [...phases];
  closeBody();
  expect((await model).children).toHaveLength(1);
  expect(whileReading).toEqual([]);
  expect(phases).toEqual(['parse']);
});
