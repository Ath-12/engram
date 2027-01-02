import { groupPoints, type MapBrain, type MapPoint } from './map-model';

export type TopicLink = { from_id: string; to_id: string };

// Build a display-only projection. Never edit published coordinates.
export function displayPoints(points: MapPoint[]) {
  const groups = groupPoints(points);
  const inbox = groups.find((b) => b.unsorted);
  if (!inbox) return layoutBrains(groups);
  const clustered = layoutBrains(groups.filter((b) => !b.unsorted));
  // Keep nearby passages from the same file together so the file view remains
  // usable.
  const sorted = [...inbox.points].sort(
    (a, b) =>
      a.primary_source_id.localeCompare(b.primary_source_id) ||
      a.note_id.localeCompare(b.note_id),
  );
  return [...clustered, ...looseBand(sorted, outerRadius(clustered))];
}

export const outerRadius = (clustered: readonly MapPoint[]) =>
  Math.max(1, ...clustered.map((p) => Math.hypot(p.x, p.y, p.z))) * 1.1;

/** A loose band of notes around the published groups. */
export function looseBand(points: readonly MapPoint[], radius: number) {
  return points.map((p, i) => {
    const a = (Math.PI * 2 * i) / points.length + Math.PI / 2;
    const r = radius * (1 + 0.037 * Math.sin(i * 17.7));
    return {
      ...p,
      x: r * Math.cos(a),
      y: r * Math.sin(a) * 0.94,
      z: r * (0.32 * Math.sin(a) + 0.045 * Math.cos(i * 13.31)),
    };
  });
}
// Sample nested spheres with a golden-angle spiral. Pick the point with
// the most clearance in both the opening projection and the full volume.
export function shellCenters(count: number) {
  const size = Math.max(2.6, Math.sqrt(count) * 1.22);
  const samples = Array.from(
    { length: Math.max(192, Math.min(3000, count * 10)) },
    (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / Math.max(192, Math.min(3000, count * 10));
      const a = i * 2.399963229728653;
      const r = Math.sqrt(1 - y * y);
      return { x: r * Math.cos(a), y, z: r * Math.sin(a) };
    },
  );
  const shells = count < 9 ? [1, 0.7] : [1, 0.82, 1, 0.6, 1, 0.82];
  const candidates = [...new Set(shells)].flatMap((radius) =>
    samples.map((v) => {
      const x = v.x * radius,
        y = v.y * radius,
        z = v.z * radius;
      const u = (x - 0.06 * z) / (1 - 0.32 * z),
        v2 = (y - 0.12 * z) / (1 - 0.32 * z);
      return { x, y, z, u, v: v2, radius, gap: u * u + v2 * v2 };
    }),
  );
  const centers = [];
  for (let i = 0; i < count; i++) {
    const radius = shells[i % shells.length];
    const best = candidates.reduce((a, b) =>
      b.radius === radius && (a.radius !== radius || b.gap > a.gap) ? b : a,
    );
    centers.push({ x: best.x * size, y: best.y * size, z: best.z * size });
    for (const p of candidates) {
      const screen = (p.u - best.u) ** 2 + (p.v - best.v) ** 2;
      const world =
        (p.x - best.x) ** 2 + (p.y - best.y) ** 2 + (p.z - best.z) ** 2;
      p.gap = Math.min(
        p.gap,
        screen,
        world * 0.7,
        (p.x - best.x) ** 2 + (p.y - best.y) ** 2,
      );
    }
  }
  return centers;
}

/** Assigns large groups first, with stable ID ties. */
export function brainCenters(
  groups: readonly { id: string; size: number }[],
  centers = shellCenters(groups.length),
) {
  const ranked = [...groups].sort(
    (a, b) => b.size - a.size || a.id.localeCompare(b.id),
  );
  return new Map(ranked.map((group, i) => [group.id, centers[i]]));
}

/** Very dense clouds get more space to avoid saturated pixels. */
export const brainRadius = (notes: number) =>
  0.31 + Math.min(0.42, Math.sqrt(notes) * 0.012);

// Keep file neighbourhoods intact.
function layoutBrains(groups: MapBrain[]) {
  const slots = brainCenters(
    groups.map(({ id, points }) => ({ id, size: points.length })),
  );
  return groups.flatMap((brain) => {
    const c = slots.get(brain.id)!;
    const n = brain.points.length;
    const center = brain.points.reduce(
      (p, q) => ({ x: p.x + q.x / n, y: p.y + q.y / n, z: p.z + q.z / n }),
      { x: 0, y: 0, z: 0 },
    );
    const extent = Math.max(
      0.001,
      ...brain.points.map((p) =>
        Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z),
      ),
    );
    const scale = brainRadius(n) / extent;
    return brain.points.map((p) => ({
      ...p,
      x: c.x + (p.x - center.x) * scale,
      y: c.y + (p.y - center.y) * scale,
      z: c.z + (p.z - center.z) * scale,
    }));
  });
}

export function topicPairs(brains: MapBrain[], links: TopicLink[]) {
  const indices = new Map(brains.map((brain, i) => [brain.id, i]));
  const degree = brains.map(() => 0);
  const pairs: [number, number][] = [];
  for (const { from_id, to_id } of links) {
    const a = indices.get(from_id),
      b = indices.get(to_id);
    if (
      a === undefined ||
      b === undefined ||
      a === b ||
      brains[a].unsorted ||
      brains[b].unsorted ||
      degree[a] >= 2 ||
      degree[b] >= 2
    )
      continue;
    pairs.push([a, b]);
    degree[a]++;
    degree[b]++;
    if (pairs.length >= Math.min(12, Math.ceil(brains.length / 2))) break;
  }
  return pairs;
}

export function brainDiameter(count: number) {
  return 32 + Math.min(44, Math.log2(1 + count) * 5);
}

// Nearer projections have more room for alternative label anchors.
export function labelOffsets(small: boolean, zoom: number) {
  const basic = small ? [9, 19, 30] : [11, 24, 38];
  return zoom > 1.1 ? [...basic, 50, 64] : basic;
}
