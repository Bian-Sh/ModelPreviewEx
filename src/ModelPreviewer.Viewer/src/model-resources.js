const MODEL_ORIGIN = 'https://model.local';

export function modelResourceScope(input, page = globalThis.location?.href ?? input) {
  const viewer = new URL(page);
  const model = new URL(input, viewer);
  const expected = viewer.origin === 'https://viewer.app' ? MODEL_ORIGIN : viewer.origin;
  const directory = new URL('.', model);

  function resolve(inputURL) {
    if (/^data:(?:image\/|application\/(?:octet-stream|gltf-buffer)(?:[;,]))/i.test(inputURL)) return inputURL;
    if (inputURL.startsWith(`blob:${viewer.origin}/`)) return inputURL;
    const address = new URL(inputURL.replaceAll('\\', '/').replaceAll('#', '%23'), directory);
    const segments = address.pathname.split('/').slice(1).map(decodeURIComponent);
    if (address.origin !== expected || address.username || address.password ||
      !address.pathname.startsWith(directory.pathname) || segments.some((segment) =>
        /[:/\\\u0000-\u001f]|[. ]$/.test(segment))) {
      throw new Error('模型资源不在当前目录范围内。');
    }
    return address.href;
  }

  const url = resolve(model.href);
  const filename = decodeURIComponent(model.pathname.split('/').at(-1));
  return { url, filename, resolve };
}
