import { expect, test } from 'vitest';
import {
  brainDiameter,
  displayPoints,
  shellCenters,
  labelOffsets,
  topicPairs,
} from './galaxy-layout';
import { groupPoints } from './map-model';

function fixture(count: number) {
  return Array.from({ length: count * 40 }, (_, i) => ({
    brain_id: String(Math.floor(i / 40)),
    brain_name: 'Group ' + Math.floor(i / 40),
    note_id: 'n' + i,
    primary_source_id: 'f' + i,
    sources: [{ id: 'f' + i, label: 'Guide' }],
    x: Math.cos(i % 40),
    y: Math.sin(i % 40),
    z: 0,
  }));
}
test.each([6, 20, 90])(
  'separates %i coincident brains, preserving each note and its published data',
  (count) => {
    const points = fixture(count);
    const original = structuredClone(points);
    const laidOut = displayPoints(points);
    expect(points).toEqual(original);
    expect(laidOut).toEqual(displayPoints(points));
    expect(laidOut.map((p) => p.note_id)).toEqual(points.map((p) => p.note_id));
    const centers = groupPoints(laidOut).map((brain) =>
      brain.points.reduce(
        (s, p) => ({ x: s.x + p.x / 40, y: s.y + p.y / 40 }),
        { x: 0, y: 0 },
      ),
    );
    expect(centers).toHaveLength(count);
    let min = Infinity;
    centers.forEach((p, i) => {
      for (const q of centers.slice(i + 1))
        min = Math.min(min, Math.hypot(p.x - q.x, p.y - q.y));
    });
    expect(min).toBeGreaterThan(0.99);
  },
);
test('limits lines to supplied relationships and reveals more names on zoom', () => {
  const brains = groupPoints(fixture(6));
  expect(topicPairs(brains, [])).toEqual([]);
  expect(
    topicPairs(
      brains,
      ['1', '2', '3', 'unknown'].map((to_id) => ({ from_id: '0', to_id })),
    ),
  ).toEqual([
    [0, 1],
    [0, 2],
  ]);
  expect(brainDiameter(200)).toBeGreaterThan(brainDiameter(20));
  for (const small of [true, false])
    expect(labelOffsets(small, 2).length).toBeGreaterThan(
      labelOffsets(small, 1).length,
    );
});

test('Inbox stays intact in data while its notes form a loose outer ring', () => {
  const points = fixture(6).map((p) =>
    p.brain_id === '0' ? { ...p, brain_name: 'Inbox' } : p,
  );
  const result = displayPoints(points);
  const dust = result.filter((p) => p.brain_name === 'Inbox');
  expect(dust).toHaveLength(40);
  const radius = (p: (typeof points)[number]) => Math.hypot(p.x, p.y, p.z);
  expect(Math.min(...dust.map(radius))).toBeGreaterThan(
    Math.max(...result.filter((p) => p.brain_name !== 'Inbox').map(radius)),
  );
  expect(groupPoints(result).find((b) => b.unsorted)?.name).toBe(
    'Unsorted notes',
  );
  expect(dust[0].note_id).not.toBeUndefined();
});

test('the opening projection has three nested shells and real depth', () => {
  const centers = shellCenters(88);
  expect(
    new Set(centers.map((p) => Math.hypot(p.x, p.y, p.z).toFixed(3))).size,
  ).toBe(3);
  expect(centers.some((p) => p.z > 3)).toBe(true);
  expect(centers.some((p) => p.z < -3)).toBe(true);
});
