export function bindRenderBackend(container, { software, known, switchTo, signal }) {
  const group = container.querySelector('#viewport-render-backend-group');
  const trigger = group.querySelector('#viewport-render-backend');
  const menu = group.querySelector('#viewport-render-backend-menu');
  const options = [...menu.querySelectorAll('[data-backend]')];
  const selected = software ? 1 : 0;
  const listen = (element, event, handler) => element.addEventListener(event, handler, { signal });

  trigger.querySelector('.render-backend-label').textContent = software ? '软件渲染' : known ? '硬件渲染' : '硬件优先';
  trigger.querySelector('.render-backend-arrow').hidden = !switchTo;
  trigger.dataset.software = String(software);
  setPending(false);
  for (const [index, option] of options.entries()) option.setAttribute('aria-checked', String(index === selected));

  function showMenu(open, focus = false) {
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) options[selected].focus();
    else if (focus) trigger.focus();
  }

  function setPending(pending) {
    trigger.disabled = !switchTo || pending;
  }

  function choose(nextSoftware) {
    if (trigger.disabled) return;
    showMenu(false, nextSoftware === software);
    if (nextSoftware === software) return;
    setPending(true);
    if (!switchTo(nextSoftware)) setPending(false);
  }

  if (switchTo) {
    trigger.title = '选择渲染模式';
    listen(trigger, 'click', () => { if (!trigger.disabled) showMenu(menu.hidden, true); });
    for (const option of options) listen(option, 'click', () => choose(option.dataset.backend === 'software'));
    listen(container, 'pointerdown', (event) => { if (!group.contains(event.target)) showMenu(false); });
    listen(group, 'focusout', (event) => { if (!group.contains(event.relatedTarget)) showMenu(false); });
    listen(group, 'keydown', (event) => {
      if (menu.hidden) {
        if (event.target !== trigger || trigger.disabled || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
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
