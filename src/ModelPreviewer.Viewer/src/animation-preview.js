import { AnimationMixer, MathUtils } from 'three';

export function createAnimationPlayer(root, clips) {
  const mixer = new AnimationMixer(root);
  let index = -1;
  let action;
  let playing = false;

  function select(next) {
    if (!clips[next] || index === next) return;
    action?.stop();
    index = next;
    action = mixer.clipAction(clips[index]).reset().play();
    action.paused = !playing;
    mixer.update(0);
  }

  function play(active) {
    playing = active && clips[index].duration > 0;
    action.paused = !playing;
  }

  select(0);
  return {
    select, play,
    seek(seconds) {
      play(false);
      action.time = MathUtils.clamp(seconds, 0, clips[index].duration);
      mixer.update(0);
    },
    update(delta) { if (playing) mixer.update(delta); },
    get playing() { return playing; },
    get time() { return action.time; },
    get duration() { return clips[index].duration; },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}

export function bindAnimationPreview(container, clips, player, requestRender) {
  const toolbar = container.querySelector('#animation-preview');
  const play = toolbar.querySelector('#clip-play');
  const clip = toolbar.querySelector('#clip-select');
  const timeline = toolbar.querySelector('#clip-time');
  const timecode = toolbar.querySelector('output');
  const abort = new AbortController();
  const { signal } = abort;
  let scrubPointer = null;
  for (const [index, animation] of clips.entries()) clip.add(new Option(animation.name || `Clip ${index + 1}`, index));

  function update() {
    const playing = String(player.playing);
    if (play.getAttribute('aria-pressed') !== playing) {
      play.setAttribute('aria-pressed', playing);
      play.title = player.playing ? '暂停动画' : '播放动画';
      play.setAttribute('aria-label', play.title);
    }
    if (Number(timeline.max) !== player.duration) {
      timeline.max = String(player.duration);
      play.disabled = timeline.disabled = !(player.duration > 0);
    }
    timeline.value = String(player.time);
    timecode.value = `${player.time.toFixed(2)} / ${player.duration.toFixed(2)}`;
  }

  play.addEventListener('click', () => { player.play(!player.playing); update(); requestRender(); }, { signal });
  clip.addEventListener('change', () => { player.select(Number(clip.value)); update(); requestRender(); }, { signal });
  timeline.addEventListener('input', () => { player.seek(timeline.valueAsNumber); update(); requestRender(); }, { signal });
  function scrub(event) {
    const bounds = timeline.getBoundingClientRect();
    const thumbRadius = 7;
    const fraction = (event.clientX - bounds.left - thumbRadius) / Math.max(1, bounds.width - 2 * thumbRadius);
    player.seek(fraction * player.duration);
    update();
    requestRender();
  }
  timeline.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || !player.duration) return;
    event.preventDefault();
    timeline.focus({ preventScroll: true });
    timeline.setPointerCapture(event.pointerId);
    scrubPointer = event.pointerId;
    scrub(event);
  }, { signal });
  timeline.addEventListener('pointermove', (event) => {
    if (event.pointerId === scrubPointer) scrub(event);
  }, { signal });
  timeline.addEventListener('pointerup', (event) => {
    if (event.pointerId !== scrubPointer) return;
    scrub(event);
    scrubPointer = null;
  }, { signal });
  timeline.addEventListener('lostpointercapture', () => { scrubPointer = null; }, { signal });
  update();
  toolbar.hidden = false;
  return { update, dispose() { abort.abort(); clip.replaceChildren(); } };
}
