import { parseViewerParams } from './params.js';
import { startViewer } from './interactive-viewer.js';
import './styles.css';

const params = parseViewerParams(window.location.search);
const canvas = document.getElementById('canvas');
const container = document.getElementById('app');
startViewer({ canvas, container, params });
