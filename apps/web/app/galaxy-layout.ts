import { groupPoints, type MapBrain, type MapPoint } from './map-model';

export type TopicLink = { from_id: string; to_id: string };

// Evenly spaced rings bound the minimum separation without a force simulation.
// Preserve each group's local structure and the published data itself.
export function displayPoints(points: MapPoint[]) {
  const groups = groupPoints(points);
  const inbox = groups.find((b) => b.unsorted);
  if (!inbox) return layoutBrains(groups);
  const clustered = layoutBrains(groups.filter((b) => !b.unsorted));
  const radius =
    Math.max(1, ...clustered.map((p) => Math.hypot(p.x, p.y, p.z))) * 1.15;
  // A loose band of notes around the published groups. Keep nearby
  // passages from the same file together so the file view remains usable.
  const sorted = [...inbox.points].sort(
    (a, b) =>
      a.primary_source_id.localeCompare(b.primary_source_id) ||
      a.note_id.localeCompare(b.note_id),
  );
  const dust = sorted.map((p, i) => {
    const a = (Math.PI * 2 * i) / sorted.length + Math.PI / 2;
    const r = radius * (1 + 0.037 * Math.sin(i * 17.7));
    return {
      ...p,
      x: r * Math.cos(a),
      y: r * Math.sin(a) * 0.94,
      z: r * (0.32 * Math.sin(a) + 0.045 * Math.cos(i * 13.31)),
    };
  });
  return [...clustered, ...dust];
}
function layoutBrains(groups: MapBrain[]) {
  if (groups.length < 2) return groups.flatMap((b) => b.points);
  const centers = groups.map((brain) => {
    const n = brain.points.length;
    const mean = brain.points.reduce(
      (p, q) => ({ x: p.x + q.x / n, y: p.y + q.y / n, z: p.z + q.z / n }),
      { x: 0, y: 0, z: 0 },
    );
    return { brain, ...mean };
  });
  const cx = centers.reduce((sum, c) => sum + c.x, 0) / centers.length;
  const cy = centers.reduce((sum, c) => sum + c.y, 0) / centers.length;
  const slots: { x: number; y: number }[] = [];
  if (groups.length > 6) slots.push({ x: 0, y: 0 });
  const rings = Math.ceil(
    (Math.sqrt(1 + (4 * (groups.length - slots.length)) / 3) - 1) / 2,
  );
  for (let ring = 1; slots.length < groups.length; ring++) {
    const weight = ((rings + ring) * (rings - ring + 1)) / 2;
    const count = Math.min(
      6 * ring,
      Math.ceil(((groups.length - slots.length) * ring) / weight),
    );
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count + ring * 0.43;
      slots.push({ x: Math.cos(angle) * ring, y: Math.sin(angle) * ring });
    }
  }
  const magnitude = Math.max(
    1,
    ...centers.map((c) => Math.hypot(c.x - cx, c.y - cy)),
  );
  const radius = Math.max(...slots.map((p) => Math.hypot(p.x, p.y)));
  return centers.flatMap(({ brain, x, y, z }, i) => {
    const distance = (p: { x: number; y: number }) =>
      Math.hypot(
        p.x - ((x - cx) * radius) / magnitude,
        p.y - ((y - cy) * radius) / magnitude,
      );
    const closest = slots.reduce((a, b) => (distance(a) < distance(b) ? a : b));
    slots.splice(slots.indexOf(closest), 1);
    const extent = Math.max(
      0.001,
      ...brain.points.map((p) => Math.hypot(p.x - x, p.y - y, p.z - z)),
    );
    const scale = 0.39 / extent;
    const depth = Math.sin(i * 2.4) * 0.28;
    return brain.points.map((p) => ({
      ...p,
      x: closest.x + (p.x - x) * scale,
      y: closest.y + (p.y - y) * scale,
      z: depth + (p.z - z) * scale,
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
