import { parseViewerParams } from './params.js';
import { normalizePadding } from './camera-framing.js';
import { showViewerError, startViewer } from './interactive-viewer.js';
import './styles.css';

const params = parseViewerParams(window.location.search);
const settings = new URLSearchParams(window.location.search);
const value = settings.get('padding');
const canvas = document.getElementById('canvas');
const container = document.getElementById('app');
startViewer({ canvas, container, params, hostBridge: settings.get('hosted') === '1' ? window.chrome?.webview : undefined,
  forceSoftware: settings.get('software') === '1', preferences: {
  padding: normalizePadding(value?.trim() ? Number(value) : undefined),
  autoRotate: settings.get('autoRotate') === 'true',
} }).catch((error) => showViewerError(container, error, undefined, 'preview-renderer-error'));
