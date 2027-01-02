import type {
  getMapNote,
  loadBrainMap,
  listLibraryFiles,
  loadFileNotes,
} from '@engram/core';
import type { DashboardResult } from './search-model';

export type MapPoint = Awaited<ReturnType<typeof loadBrainMap>>[number];
export type MapNote = NonNullable<Awaited<ReturnType<typeof getMapNote>>>;
export type MapSearchResult = DashboardResult;

// A search may span several groups or include notes awaiting map publication.
export function mapMatches(points: MapPoint[], noteIds: readonly string[]) {
  const hits = new Set(noteIds);
  return new Set(
    points
      .filter((point) => hits.has(point.note_id))
      .map((point) => point.note_id),
  );
}

export const brainPalette = [
  '#7baaff',
  '#bc83ff',
  '#54e3cd',
  '#ffb369',
  '#ea77c6',
  '#65d7ff',
];

type SourceGroup = {
  id: string;
  label: string;
  center: [number, number, number];
  notes: MapPoint[];
  additional: MapPoint[];
};

/** The ID that core gives to the notes without a main brain. */
export const unsortedMainBrain = '00000000-0000-0000-0000-000000000000';

export function brainTitle(name: string) {
  return name === 'Inbox' ? 'Unsorted notes' : name;
}
/** Gives neighbours in the list different colours. */
export function colorPicker() {
  const used = new Set<string>();
  return (id: string) => {
    const hash =
      [...id].reduce(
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
    return color;
  };
}

/** Main brains keep the name that the person gave them. */
export function notePlace({
  brain_name,
  group,
}: {
  brain_name: string;
  group?: string;
}) {
  return group === undefined
    ? brainTitle(brain_name)
    : `${brain_name} · ${group}`;
}

export function groupPoints(points: MapPoint[]) {
  const groups = new Map<
    string,
    {
      id: string;
      name: string;
      unsorted: boolean;
      color: string;
      points: MapPoint[];
      sources: Map<string, SourceGroup>;
    }
  >();
  const pickColor = colorPicker();
  for (const point of points) {
    let group = groups.get(point.brain_id);
    if (!group) {
      group = {
        id: point.brain_id,
        name: brainTitle(point.brain_name),
        unsorted: point.brain_name === 'Inbox',
        color: pickColor(point.brain_id),
        points: [],
        sources: new Map(),
      };
      groups.set(group.id, group);
    }
    group.points.push(point);
    for (const { id, label } of point.sources) {
      let source = group.sources.get(id);
      if (!source) {
        source = { id, label, center: [0, 0, 0], notes: [], additional: [] };
        group.sources.set(id, source);
      }
      const notes =
        point.primary_source_id === id ? source.notes : source.additional;
      notes.push(point);
      source.center[0] += point.x;
      source.center[1] += point.y;
      source.center[2] += point.z;
    }
  }
  return [...groups.values()].map(({ sources, ...brain }) => ({
    ...brain,
    sources: [...sources.values()].map((source) => {
      const count = source.notes.length + source.additional.length;
      const [x, y, z] = source.center;
      return { ...source, center: [x / count, y / count, z / count] as const };
    }),
  }));
}

export type MapBrain = ReturnType<typeof groupPoints>[number];
export type MapSource = MapBrain['sources'][number];

/** As get_brain counts a group: also the notes that are drawn in another one. */
export const groupCount = ({ notes, additional }: MapSource) =>
  notes.length + additional.length;

export type LibraryFile = Awaited<ReturnType<typeof listLibraryFiles>>[number];
export type FileNote = Awaited<ReturnType<typeof loadFileNotes>>[number] & {
  group?: string;
};

export function fileMatches(points: MapPoint[], fileId: string) {
  return new Set(
    points
      .filter((point) => point.sources.some((source) => source.id === fileId))
      .map((point) => point.note_id),
  );
}
