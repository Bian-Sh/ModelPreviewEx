// Notifies the host (parent window / WebView2) that the model has been loaded,
// the camera is framed, and one frame has been rendered. In Phase 2 the C# host
// will call CoreWebView2.CapturePreview() upon receiving this message; here we
// only signal readiness so the viewer stays web-only and testable.
export function signalThumbnailReady() {
  const message = { source: 'model-previewer', type: 'thumbnail-ready' };
  // Observable from a parent page (e.g. dev tooling) or the WebView2 host.
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    window.parent.postMessage(message, '*');
  }
  if (typeof window !== 'undefined') {
    window.postMessage(message, '*');
  }
  return message;
}
