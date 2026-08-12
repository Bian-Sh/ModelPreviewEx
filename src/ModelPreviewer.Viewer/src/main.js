import { parseViewerParams } from './params.js';
import { startViewer } from './interactive-viewer.js';
import './styles.css';

// Status readable by the host via ExecuteScriptAsync (postMessage channel turned
// out unreliable in the shell). Updated through the viewer lifecycle.
window.__viewerStatus = 'main-start';

const params = parseViewerParams(window.location.search);
const canvas = document.getElementById('canvas');
const container = document.getElementById('app');
startViewer({ canvas, container, params });
