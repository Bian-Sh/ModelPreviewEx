export function bindPreviewToolbar(container, callbacks) {
  const toolbar = container.querySelector('#toolbar');
  const options = toolbar.querySelector('details');
  const reset = toolbar.querySelector('#reset-view');
  const auto = toolbar.querySelector('#auto-rotate');
  const tools = [...toolbar.querySelectorAll('[data-tool]')];
  const canvas = container.querySelector('#canvas');
  const abort = new AbortController();
  const listen = (element, event, handler) => element.addEventListener(event, handler, { signal: abort.signal });
  const pressed = (element, active) => element.setAttribute('aria-pressed', String(active));

  pressed(auto, callbacks.autoRotate);
  options.open = false;
  for (const button of tools) pressed(button, button.dataset.tool === 'rotate');
  listen(reset, 'click', callbacks.onReset);
  function selectTool(name) {
    for (const button of tools) pressed(button, button.dataset.tool === name);
    callbacks.onTool(name);
  }
  for (const button of tools) listen(button, 'click', () => selectTool(button.dataset.tool));
  listen(container, 'keydown', (event) => {
    if ((event.target !== canvas && !toolbar.contains(event.target)) ||
      event.altKey || event.ctrlKey || event.metaKey || !callbacks.canSelectTool()) return;
    const tool = { KeyW: 'move', KeyE: 'rotate', KeyR: 'scale' }[event.code];
    if (!tool) return;
    selectTool(tool);
    event.preventDefault();
  });
  for (const [id, toggle] of [['auto-rotate', callbacks.onAutoRotate], ['toggle-light', callbacks.onToggleLight],
    ['toggle-grid', callbacks.onToggleGrid], ['toggle-sky', callbacks.onToggleSky], ['toggle-handles', callbacks.onToggleHandles]]) {
    const button = toolbar.querySelector(`#${id}`);
    if (id !== 'auto-rotate') pressed(button, id === 'toggle-light' ? callbacks.light : true);
    listen(button, 'click', () => pressed(button, toggle()));
  }

  const modes = [...toolbar.querySelectorAll('[data-mode]')];
  for (const button of modes) {
    pressed(button, button.dataset.mode === 'textured');
    listen(button, 'click', () => {
      callbacks.onRenderMode(button.dataset.mode);
      for (const mode of modes) pressed(mode, mode === button);
    });
  }

  listen(container, 'pointerdown', (event) => {
    if (!options.contains(event.target)) options.open = false;
  });
  listen(options, 'keydown', (event) => {
    if (event.key !== 'Escape' || !options.open) return;
    options.open = false;
    options.querySelector('summary').focus();
  });

  toolbar.hidden = false;
  return () => abort.abort();
}
