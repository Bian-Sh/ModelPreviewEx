const ALLOWED_MODES = new Set(['thumbnail', 'interactive']);
const DEFAULT_SIZE = 256;
const MIN_SIZE = 16;
const MAX_SIZE = 1024;

function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function parseViewerParams(search = '') {
  const params = new URLSearchParams(search || '');
  const rawMode = (params.get('mode') || 'thumbnail').toLowerCase();
  const model = params.get('model');
  const size = clampInt(params.get('size'), MIN_SIZE, MAX_SIZE, DEFAULT_SIZE);
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : 'thumbnail';
  return { mode, model, size };
}
