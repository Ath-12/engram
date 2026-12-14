import type { getMapNote, loadBrainMap } from '@engram/core';
import type { DashboardResult } from './search-model';

export type MapPoint = Awaited<ReturnType<typeof loadBrainMap>>[number];
export type MapNote = NonNullable<Awaited<ReturnType<typeof getMapNote>>>;
export type MapSearchResult = Pick<
  DashboardResult,
  'brain' | 'route' | 'proof' | 'empty_reason'
> & {
  noteIds: string[];
};

export const brainPalette = [
  '#7baaff',
  '#bc83ff',
  '#54e3cd',
  '#ffb369',
  '#ea77c6',
  '#65d7ff',
];

export function groupPoints(points: MapPoint[]) {
  const groups = new Map<
    string,
    { id: string; name: string; color: string; points: MapPoint[] }
  >();
  const used = new Set<string>();
  for (const point of points) {
    let group = groups.get(point.brain_id);
    if (!group) {
      const hash =
        [...point.brain_id].reduce(
          (value, char) => Math.imul(31, value) + char.charCodeAt(0),
          0,
        ) >>> 0;
      const preferred = hash % brainPalette.length;
      if (used.size === brainPalette.length) used.clear();
      const palette = [
        ...brainPalette.slice(preferred),
        ...brainPalette.slice(0, preferred),
      ];
      const color = palette.find((candidate) => !used.has(candidate))!;
      used.add(color);
      group = {
        id: point.brain_id,
        name: point.brain_name,
        color,
        points: [],
      };
      groups.set(group.id, group);
    }
    group.points.push(point);
  }
  return [...groups.values()];
}

export type MapBrain = ReturnType<typeof groupPoints>[number];
