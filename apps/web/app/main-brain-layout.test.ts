import type { GalaxyBrain } from '@engram/core';
import { expect, test } from 'vitest';
import { layoutMainBrains, noteSpot } from './main-brain-layout';
import type { MapBrain } from './map-model';

type Notes = GalaxyBrain['groups'][number]['notes'];
const noteId = (n: number) =>
  '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
let next = 0;
const notes = (count: number, stored = true): Notes =>
  Array.from({ length: count }, () => {
    const n = ++next;
    return {
      id: noteId(n),
      ...(stored && {
        at: [Math.cos(n) * 9, Math.sin(n) * 9, n % 5] as [
          number,
          number,
          number,
        ],
      }),
    };
  });
const brain = (
  name: string,
  groups: Notes[],
  extra: Partial<GalaxyBrain> = {},
): GalaxyBrain => ({
  id: 'brain-' + name,
  name,
  unsorted: false,
  note_count: groups.reduce((sum, group) => sum + group.length, 0),
  groups: groups.map((notes, i) => ({
    id: name + '-' + i,
    name: name + ' file ' + i,
    notes,
    also: [],
  })),
  ...extra,
});
type Point = { x: number; y: number; z: number };
const apart = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const at = ([x, y, z]: readonly [number, number, number]) => ({ x, y, z });
const ball = (source: MapBrain['sources'][number]) =>
  Math.max(...source.notes.map((p) => apart(p, at(source.center))));

test('keeps the order, and an empty brain takes no space', () => {
  const library = [
    brain('Small', [notes(3)]),
    brain('Empty', []),
    brain('Large', [notes(200), notes(40), notes(1)]),
    brain('One note', [notes(1)]),
  ];
  const original = structuredClone(library);
  const laidOut = layoutMainBrains(library);
  expect(library).toEqual(original);
  expect(laidOut).toEqual(layoutMainBrains(library));
  expect(laidOut.map(({ name, points }) => [name, points.length])).toEqual([
    ['Small', 3],
    ['Empty', 0],
    ['Large', 241],
    ['One note', 1],
  ]);
  const without = layoutMainBrains(library.filter((b) => b.note_count));
  expect(laidOut.flatMap((b) => b.points)).toEqual(
    without.flatMap((b) => b.points),
  );
  for (const point of laidOut.flatMap((b) => b.points))
    expect([point.x, point.y, point.z].every(Number.isFinite)).toBe(true);
});

test('the groups of a brain are separate balls, with the largest in the middle', () => {
  const [laidOut, neighbour] = layoutMainBrains([
    brain('Large', [notes(120), ...Array.from({ length: 30 }, () => notes(5))]),
    brain('Other', [notes(90)]),
  ]);
  for (const [i, a] of laidOut.sources.entries())
    for (const b of laidOut.sources.slice(i + 1))
      expect(apart(at(a.center), at(b.center))).toBeGreaterThan(
        ball(a) + ball(b),
      );
  const middle = at(laidOut.sources[0].center);
  for (const other of neighbour.points)
    for (const point of laidOut.points)
      expect(apart(point, other)).toBeGreaterThan(0.1);
  for (const source of laidOut.sources.slice(1))
    expect(apart(middle, at(source.center))).toBeGreaterThan(ball(source));
});

test('a note without a stored position keeps a fixed place in its group', () => {
  const [fresh] = notes(1, false);
  const old = notes(40);
  const place = (members: Notes) => {
    const [{ sources }] = layoutMainBrains([brain('A', [members])]);
    const [source] = sources;
    const point = source.notes.find((p) => p.note_id === fresh.id)!;
    return { source, point };
  };
  const first = place([...old, fresh]);
  expect(Number.isFinite(first.point.x)).toBe(true);
  // A reload, and the same notes in another order.
  expect(place([...old, fresh]).point).toEqual(first.point);
  expect(place([fresh, ...[...old].reverse()]).point).toEqual(first.point);
  // Only the note ID decides the place inside the ball of its group.
  const spot = noteSpot(fresh.id);
  expect(Math.hypot(...spot)).toBeLessThanOrEqual(1);
  const direction = [
    first.point.x - first.source.center[0],
    first.point.y - first.source.center[1],
    first.point.z - first.source.center[2],
  ];
  const size = Math.hypot(...direction) / Math.hypot(...spot);
  direction.forEach((axis, i) => expect(axis / size).toBeCloseTo(spot[i], 6));
  expect(noteSpot(noteId(900))).not.toEqual(noteSpot(noteId(901)));
  // A group that no dream has seen at all.
  const [{ points }] = layoutMainBrains([brain('New', [notes(30, false)])]);
  expect(new Set(points.map(({ x, y, z }) => `${x},${y},${z}`)).size).toBe(30);
});

test('Unsorted is a loose band around every main brain', () => {
  const laidOut = layoutMainBrains([
    brain('A', [notes(90)]),
    brain('B', [notes(20), notes(4)]),
    brain('Unsorted', [notes(50), notes(9, false)], { unsorted: true }),
  ]);
  const radius = ({ x, y, z }: Point) => Math.hypot(x, y, z);
  const band = laidOut[2];
  expect(band.unsorted).toBe(true);
  expect(Math.min(...band.points.map(radius))).toBeGreaterThan(
    Math.max(...laidOut.slice(0, 2).flatMap((b) => b.points.map(radius))),
  );
  // Before anything is sorted, the band is all there is.
  const [only] = layoutMainBrains([
    brain('Unsorted', [notes(12)], { unsorted: true }),
  ]);
  expect(only.points).toHaveLength(12);
});

test('a note from two files is one star that both groups know', () => {
  const [shared, ...rest] = notes(4);
  const library = [
    brain('A', [[shared, rest[0]], [rest[1]], []], { note_count: 3 }),
  ];
  library[0].groups[1].also.push(shared.id);
  // Every note of the last file stands in another one.
  library[0].groups[2].also.push(shared.id);
  const [{ points, sources }] = layoutMainBrains(library);
  expect(points.filter((p) => p.note_id === shared.id)).toHaveLength(1);
  const star = points.find((p) => p.note_id === shared.id)!;
  expect(star.primary_source_id).toBe('A-0');
  expect(star.sources.map(({ id }) => id)).toEqual(['A-0', 'A-1', 'A-2']);
  expect(
    sources.map(({ notes, additional }) => [notes.length, additional.length]),
  ).toEqual([
    [2, 0],
    [1, 1],
    [0, 1],
  ]);
  expect(at(sources[2].center)).toEqual({ x: star.x, y: star.y, z: star.z });
});
