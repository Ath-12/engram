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
    if (
      occupied.some(
        (box) =>
          left < box.right + 4 &&
          bounds.right > box.left - 4 &&
          top < box.bottom + 4 &&
          bounds.bottom > box.top - 4,
      )
    )
      continue;
    return bounds;
  }
  return null;
}
