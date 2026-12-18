import type { LabelBox } from './galaxy-quality';

export function fitSphere(
  radius: number,
  minimumRadius: number,
  fov: number,
  width: number,
  height: number,
  frame: LabelBox,
  near: number,
) {
  const tangent = Math.tan((fov * Math.PI) / 360);
  // The sphere is centered on the optical axis, shifted into the free rectangle.
  const angle = Math.atan(
    (tangent * Math.min(frame.right - frame.left, frame.bottom - frame.top)) /
      height,
  );
  const paddedRadius = Math.max(radius, minimumRadius) * 1.12;
  return {
    distance: Math.max(paddedRadius / Math.sin(angle), radius + 2 * near),
    offsetX: (width - frame.left - frame.right) / 2,
    offsetY: (height - frame.top - frame.bottom) / 2,
  };
}

export function freeFrame(
  width: number,
  height: number,
  panels: readonly LabelBox[],
): LabelBox {
  const inset = Math.min(24, width / 8, height / 8);
  const bounds = {
    left: inset,
    top: inset,
    right: width - inset,
    bottom: height - inset,
  };
  const x = [bounds.left, bounds.right];
  const y = [bounds.top, bounds.bottom];
  const occupied = panels
    .map((panel) => ({
      left: Math.max(bounds.left, panel.left - 12),
      top: Math.max(bounds.top, panel.top - 12),
      right: Math.min(bounds.right, panel.right + 12),
      bottom: Math.min(bounds.bottom, panel.bottom + 12),
    }))
    .filter((panel) => panel.left < panel.right && panel.top < panel.bottom);
  for (const panel of occupied) {
    x.push(panel.left, panel.right);
    y.push(panel.top, panel.bottom);
  }
  x.sort((a, b) => a - b);
  y.sort((a, b) => a - b);
  let best = bounds;
  let bestScore = 0;
  for (let l = 0; l < x.length; l++) {
    for (let r = l + 1; r < x.length; r++) {
      for (let t = 0; t < y.length; t++) {
        for (let b = t + 1; b < y.length; b++) {
          const candidate = {
            left: x[l],
            top: y[t],
            right: x[r],
            bottom: y[b],
          };
          const w = candidate.right - candidate.left;
          const h = candidate.bottom - candidate.top;
          // Maximize the limiting field of view, then use area to break ties.
          const score = Math.min(w, h) + (w * h) / (width * height);
          if (
            score <= bestScore ||
            occupied.some(
              (panel) =>
                candidate.left < panel.right &&
                candidate.right > panel.left &&
                candidate.top < panel.bottom &&
                candidate.bottom > panel.top,
            )
          )
            continue;
          best = candidate;
          bestScore = score;
        }
      }
    }
  }
  return best;
}
