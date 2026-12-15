import { AnimationClip, Object3D, VectorKeyframeTrack } from 'three';
import { vi } from 'vitest';
import { bindAnimationPreview, createAnimationPlayer } from '../src/animation-preview.js';

test('inspects static poses, plays, pauses, loops and switches clips', () => {
  const root = new Object3D();
  const first = new AnimationClip('First', 2, [new VectorKeyframeTrack('.position', [0, 2], [0, 0, 0, 10, 0, 0])]);
  const second = new AnimationClip('Second', 4, [new VectorKeyframeTrack('.position', [0, 4], [0, 5, 0, 0, 9, 0])]);
  const player = createAnimationPlayer(root, [first, second]);
  expect(player.playing).toBe(false);
  player.seek(1);
  expect(root.position.x).toBeCloseTo(5);
  player.update(0.8);
  expect(player.time).toBe(1);
  player.play(true);
  player.update(1.2);
  expect(player.time).toBeCloseTo(0.2);
  player.select(1);
  expect(root.position.toArray()).toEqual([0, 5, 0]);
  expect(player.duration).toBe(4);
  player.seek(100);
  expect(player.playing).toBe(false);
  expect(root.position.y).toBeCloseTo(9);
  player.dispose();
  expect(root.position.toArray()).toEqual([0, 0, 0]);
});

test('同一选择器只保留当前模型的片段，卸载后清空', () => {
  const options = [];
  const control = () => Object.assign(new EventTarget(), {
    getAttribute: () => null, setAttribute() {},
  });
  const clip = Object.assign(control(), {
    add: (option) => options.push(option),
    replaceChildren: () => { options.length = 0; },
  });
  const controls = { '#clip-play': control(), '#clip-select': clip, '#clip-time': control(), output: {} };
  const container = { querySelector: () => ({ querySelector: (id) => controls[id] }) };
  vi.stubGlobal('Option', class { constructor(text, value) { Object.assign(this, { text, value }); } });
  try {
    for (const names of [['走路', '跑步'], ['静止']]) {
      const clips = names.map((name) => new AnimationClip(name, 1, []));
      const bindings = bindAnimationPreview(container, clips, createAnimationPlayer(new Object3D(), clips), () => {});
      expect(options.map(({ text }) => text)).toEqual(names);
      bindings.dispose();
      expect(options).toHaveLength(0);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
