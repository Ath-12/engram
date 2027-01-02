import type { Pool, PoolClient } from 'pg';
import { BrainInputError, withBrainRead } from './brains.ts';
import {
  groupKey,
  groupNotes,
  readMainBrains,
  unsortedBrain,
  type MainBrain,
} from './main-brains.ts';
import {
  loadResultEvidence,
  readBrainExamples,
  readMainBrainLinks,
  readPlacedNotes,
  readSearchableNotes,
  type PlacedNote,
} from './search-store.ts';

export type { PlacedNote } from './search-store.ts';

export interface GalaxyNote {
  id: string;
  /** Where the last dream put it. Missing for a note that is newer. */
  at?: [number, number, number];
  /** Saved in the last 24 hours. */
  recent?: true;
}
export interface GalaxyGroup {
  id: string;
  name: string;
  /** The notes that are drawn here, in file order. */
  notes: GalaxyNote[];
  /** Notes that also belong here but are drawn in another group. */
  also: string[];
}
export interface GalaxyBrain {
  id: string;
  name: string;
  unsorted: boolean;
  note_count: number;
  groups: GalaxyGroup[];
}

/** Main brains in the person's order, then Unsorted if it has notes. */
export function mapMainBrains(
  brains: readonly Pick<MainBrain, 'id' | 'name'>[],
  rows: readonly PlacedNote[],
): GalaxyBrain[] {
  const byBrain = new Map<string, PlacedNote[]>();
  for (const row of rows) {
    const own = byBrain.get(row.main_brain_id);
    if (own) own.push(row);
    else byBrain.set(row.main_brain_id, [row]);
  }
  return [...brains, unsortedBrain].flatMap(({ id, name }) => {
    const own = byBrain.get(id) ?? [];
    const unsorted = id === unsortedBrain.id;
    if (unsorted && !own.length) return [];
    const homes = new Map<string, { key: string; row: PlacedNote }>();
    for (const row of own)
      if (row.home) homes.set(row.note_id, { key: groupKey(row), row });
    const groups = groupNotes(own).map(({ key, name, note_ids }) => {
      const group: GalaxyGroup = { id: key, name, notes: [], also: [] };
      for (const noteId of note_ids) {
        const home = homes.get(noteId)!;
        if (home.key !== key) {
          group.also.push(noteId);
          continue;
        }
        const { x, y, z, recent } = home.row;
        group.notes.push({
          id: noteId,
          ...(x !== null && y !== null && z !== null && { at: [x, y, z] }),
          ...(recent && { recent }),
        });
      }
      return group;
    });
    return [{ id, name, unsorted, note_count: homes.size, groups }];
  });
}

/** Reads only when main brains exist, which also needs migration 0021. */
function withMainBrains<T>(
  pool: Pool,
  missing: T,
  read: (db: PoolClient, brains: MainBrain[]) => Promise<T>,
) {
  return withBrainRead(pool, async (db) => {
    const brains = await readMainBrains(db);
    return brains.length ? read(db, brains) : missing;
  });
}

/** Every searchable note by main brain and group. Null without main brains. */
export function loadMainBrainGalaxy({ pool }: { pool: Pool }) {
  return withMainBrains<GalaxyBrain[] | null>(pool, null, async (db, brains) =>
    mapMainBrains(brains, await readPlacedNotes(db)),
  );
}

export function loadMainBrainLinks({ pool }: { pool: Pool }) {
  return withMainBrains(pool, [], readMainBrainLinks);
}

export interface NotePlace {
  brain: { id: string; name: string };
  group: string;
}

/** The main brain and group in which each note is drawn. */
export function locateNotes(
  noteIds: readonly string[],
  { pool }: { pool: Pool },
) {
  return withMainBrains<Map<string, NotePlace> | null>(
    pool,
    null,
    async (db, brains) => {
      const wanted = new Set(noteIds);
      const places = new Map<string, NotePlace>();
      if (!wanted.size) return places;
      const galaxy = mapMainBrains(
        brains,
        await readPlacedNotes(db, [...wanted]),
      );
      for (const { id, name, groups } of galaxy)
        for (const group of groups)
          for (const note of group.notes)
            if (wanted.has(note.id))
              places.set(note.id, {
                brain: { id, name },
                group: group.name,
              });
      return places;
    },
  );
}

/** A searchable note, also one that no dream has placed yet. */
export function getGalaxyNote(noteId: string, { pool }: { pool: Pool }) {
  return withMainBrains(pool, null, async (db) => {
    const [note] = await readSearchableNotes(db, [noteId]);
    if (!note) return null;
    const evidence = (await loadResultEvidence(db, [note.id], null)).get(
      note.id,
    );
    return evidence ? { ...note, ...evidence } : null;
  });
}

export function loadGalaxyLabelTexts(
  noteIds: readonly string[],
  { pool }: { pool: Pool },
) {
  if (noteIds.length < 1 || noteIds.length > 32)
    throw new BrainInputError('Invalid map label selection.');
  return withMainBrains<{ id: string; text: string }[]>(pool, [], async (db) =>
    (await readSearchableNotes(db, noteIds)).map(({ id, text }) => ({
      id,
      text,
    })),
  );
}

/** Three typical notes. Null when the ID is not one of a main brain. */
export function loadMainBrainExamples(id: string, { pool }: { pool: Pool }) {
  return withMainBrains(pool, null, async (db, brains) =>
    [...brains, unsortedBrain].some((brain) => brain.id === id)
      ? readBrainExamples(db, { layer: 'main', id })
      : null,
  );
}
