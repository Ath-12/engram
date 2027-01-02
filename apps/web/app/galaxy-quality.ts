// Keep bloom, nebulae and star animation at every tier. Only sampling and
// resolution change. Start at device density, capped at 2, and adapt downward.
export const galaxyQuality = [
  {
    dpr: 0.75,
    bloomScale: 0.24,
    blurTaps: 1,
    cloudDetail: 1,
    bloomInterval: 5,
  },
  { dpr: 1, bloomScale: 0.29, blurTaps: 2, cloudDetail: 2, bloomInterval: 3 },
  {
    dpr: 1.5,
    bloomScale: 0.34,
    blurTaps: 3,
    cloudDetail: 3,
    bloomInterval: 2,
  },
  {
    dpr: 2,
    bloomScale: 0.42,
    blurTaps: 4,
    cloudDetail: 4,
    bloomInterval: 1,
  },
] as const;

export function galaxyGlowScale(brainCount: number, closeup: boolean) {
  return closeup || brainCount <= 12 ? 1 : 12 / brainCount;
}

/**
 * One zoom step is exactly 1.35, halfway between two labels. Drop the tiny
 * calculation error first, or the label flips while the zoom stays the same.
 */
export const zoomText = (zoom: number) =>
  (Math.round(zoom * 1000) / 1000).toFixed(1);

/** The size of a star in the whole galaxy. */
export function overviewStar(notes: number, brains: number, main: boolean) {
  if (brains > 30) return notes > 250 ? 4 : 6;
  // One note more must not make a main brain look much smaller.
  if (main) return 12 * Math.min(1, Math.sqrt(250 / notes));
  return notes > 250 ? 4 : 12;
}

export function createQualityController(maximum: number, target: number) {
  let tier = maximum;
  let elapsed = 0;
  let slowWindows = 0;
  let headroomWindows = 0;
  let intervals: number[] = [];
  return {
    get tier() {
      return tier;
    },
    resetSamples() {
      intervals = [];
      elapsed = slowWindows = headroomWindows = 0;
    },
    sample(ms: number) {
      if (!Number.isFinite(ms) || ms <= 0) return tier;
      intervals.push(ms);
      elapsed += ms;
      if (elapsed < 1200 || intervals.length < 8) return tier;
      intervals.sort((a, b) => a - b);
      const p95 = intervals[Math.ceil(intervals.length * 0.95) - 1];
      intervals = [];
      elapsed = 0;
      slowWindows = p95 > target ? slowWindows + 1 : 0;
      headroomWindows = p95 < target * 0.7 ? headroomWindows + 1 : 0;
      if (slowWindows >= 2 && tier > 0) {
        tier--;
        slowWindows = headroomWindows = 0;
      } else if (headroomWindows >= 10 && tier < maximum) {
        tier++;
        slowWindows = headroomWindows = 0;
      }
      return tier;
    },
  };
}

export type LabelBox = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export function sceneLabelWidth(
  characters: number,
  small: boolean,
  pending: boolean,
) {
  const maximum = small ? 144 : 210;
  // A numeric placeholder must leave room for the fetched excerpt.
  return pending
    ? maximum
    : Math.min(maximum, Math.max(46, characters * 7.4 + 18));
}

const touches = (a: LabelBox, b: LabelBox) =>
  a.left < b.right + 4 &&
  a.right > b.left - 4 &&
  a.top < b.bottom + 4 &&
  a.bottom > b.top - 4;

/** The free place closest to a point, for a name that must be shown. */
export function nearestFree(
  x: number,
  y: number,
  width: number,
  height: number,
  viewport: LabelBox,
  occupied: readonly LabelBox[],
) {
  let best: LabelBox | null = null;
  let distance = Infinity;
  for (let top = viewport.top; top + height <= viewport.bottom; top += 6)
    for (let left = viewport.left; left + width <= viewport.right; left += 8) {
      const away = Math.hypot(left + width / 2 - x, top + height / 2 - y);
      if (away >= distance) continue;
      const box = { left, top, right: left + width, bottom: top + height };
      if (occupied.some((other) => touches(box, other))) continue;
      best = box;
      distance = away;
    }
  return best;
}

export function placeLabel(
  x: number,
  y: number,
  width: number,
  height: number,
  viewport: LabelBox,
  occupied: readonly LabelBox[],
  gap = 10,
) {
  const positions = [
    [x - width / 2, y - gap - height],
    [x + gap, y - height / 2],
    [x - width / 2, y + gap],
    [x - gap - width, y - height / 2],
    [x + gap, y - gap - height],
    [x - gap - width, y - gap - height],
    [x + gap, y + gap],
    [x - gap - width, y + gap],
  ];
  for (const [left, top] of positions) {
    const bounds = { left, top, right: left + width, bottom: top + height };
    if (
      left < viewport.left ||
      top < viewport.top ||
      bounds.right > viewport.right ||
      bounds.bottom > viewport.bottom
    )
      continue;
    if (occupied.some((box) => touches(bounds, box))) continue;
    return bounds;
  }
  return null;
}
