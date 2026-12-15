export function bindRenderBackend(container, { software, known, switchTo, signal }) {
  const group = container.querySelector('#viewport-render-backend-group');
  const cycle = group.querySelector('#viewport-render-backend');
  const toggle = group.querySelector('#viewport-render-backend-toggle');
  const menu = group.querySelector('#viewport-render-backend-menu');
  const options = [...menu.querySelectorAll('[data-backend]')];
  const selected = software ? 1 : 0;
  const listen = (element, event, handler) => element.addEventListener(event, handler, { signal });

  cycle.textContent = software ? '软件渲染' : known ? '硬件渲染' : '硬件优先';
  cycle.dataset.software = String(software);
  cycle.disabled = !switchTo;
  toggle.hidden = !switchTo;
  for (const [index, option] of options.entries()) option.setAttribute('aria-checked', String(index === selected));

  function showMenu(open, focus = false) {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) options[selected].focus();
    else if (focus) toggle.focus();
  }

  function setPending(pending) {
    cycle.disabled = !switchTo || pending;
    toggle.disabled = pending;
  }

  function choose(nextSoftware) {
    if (cycle.disabled) return;
    showMenu(false, nextSoftware === software);
    if (nextSoftware === software) return;
    setPending(true);
    if (!switchTo(nextSoftware)) setPending(false);
  }

  if (switchTo) {
    cycle.title = software ? '切换到硬件渲染' : '切换到软件渲染';
    listen(cycle, 'click', () => choose(!software));
    listen(toggle, 'click', () => showMenu(menu.hidden));
    for (const option of options) listen(option, 'click', () => choose(option.dataset.backend === 'software'));
    listen(container, 'pointerdown', (event) => { if (!group.contains(event.target)) showMenu(false); });
    listen(group, 'focusout', (event) => { if (!group.contains(event.relatedTarget)) showMenu(false); });
    listen(group, 'keydown', (event) => {
      if (menu.hidden) {
        if (event.target !== toggle || toggle.disabled || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        showMenu(true);
      } else if (event.key === 'Escape') showMenu(false, true);
      else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const current = options.indexOf(event.target);
        const offset = event.key === 'ArrowUp' ? -1 : 1;
        options[current < 0 ? selected : (current + offset + options.length) % options.length].focus();
      } else return;
      event.preventDefault();
    });
  }

  return { close: () => showMenu(false), reset: () => setPending(false) };
}
