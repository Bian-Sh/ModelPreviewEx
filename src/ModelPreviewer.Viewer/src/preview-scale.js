import { Group, MathUtils } from 'three';

export function createPreviewScale(model, bounds) {
  const group = new Group();
  const originalBounds = bounds.clone();
  group.add(model);

  function updateBounds() {
    group.updateMatrix();
    bounds.copy(originalBounds).applyMatrix4(group.matrix);
  }

  return {
    group,
    alongAxis(index, pixels, pivot) {
      const previous = group.scale.getComponent(index);
      const next = MathUtils.clamp(previous * Math.exp(pixels * 0.012), 0.01, 100);
      if (next === previous) return false;
      // 只变换预览父节点，并在世界坐标中固定选中的旋转中心。
      const anchor = pivot.getComponent(index);
      const origin = group.position.getComponent(index);
      group.position.setComponent(index, anchor + (origin - anchor) * (next / previous));
      group.scale.setComponent(index, next);
      updateBounds();
      return true;
    },
    reset() {
      group.position.set(0, 0, 0);
      group.scale.setScalar(1);
      updateBounds();
    },
  };
}
