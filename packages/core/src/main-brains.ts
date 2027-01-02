import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { BrainInputError, withBrainRead } from './brains.ts';
import {
  countMainBrainNotes,
  loadNoteTexts,
  loadResultEvidence,
  readCitedNotes,
  unsortedId,
  type CitedNote,
  type Evidence,
} from './search-store.ts';

export type { CitedNote } from './search-store.ts';

/** What a note has until someone chooses a main brain for it. */
export const unsortedBrain = { id: unsortedId, name: 'Unsorted' } as const;

export interface MainBrain {
  id: string;
  name: string;
  description: string;
}

export class UnknownMainBrainError extends Error {
  /** The valid names. Empty before the first list is applied. */
  constructor(
    readonly names: string[],
    /** The need that gave the name, counted from 1, when there are several. */
    readonly need?: number,
  ) {
    super('Unknown main brain.');
  }
}
export class UnknownGroupError extends Error {
  constructor(readonly closest: string[]) {
    super('Unknown group.');
  }
}
export class AmbiguousGroupError extends Error {
  constructor(readonly choices: string[]) {
    super('Several groups have this name.');
  }
}

/** Stored text without line breaks, so it cannot start a line in a reply. */
export const oneLine = (text: string) =>
  text.replace(/[\s\p{Cc}]+/gu, ' ').trim();

/** Two names with the same key are the same name. */
export const nameKey = (name: string) =>
  oneLine(name.normalize('NFC')).replaceAll('’', "'").toLowerCase();

/** The main brains in the person's order. Empty before migration 0021. */
export async function readMainBrains(
  db: Pool | PoolClient,
): Promise<MainBrain[]> {
  const {
    rows: [{ ready }],
  } = await db.query<{ ready: boolean }>(
    "SELECT to_regclass('engram.main_brains') IS NOT NULL AS ready",
  );
  if (!ready) return [];
  const { rows } = await db.query<MainBrain>(
    `SELECT id,name,description FROM engram.main_brains
     WHERE removed_at IS NULL ORDER BY position`,
  );
  return rows;
}

export function chooseMainBrain(
  brains: readonly MainBrain[],
  name: string,
  need?: number,
) {
  const key = nameKey(name);
  const found = brains.find((brain) => nameKey(brain.name) === key);
  if (found) return found;
  if (brains.length && key === nameKey(unsortedBrain.name))
    return { ...unsortedBrain, description: null };
  throw new UnknownMainBrainError(
    brains.length
      ? [...brains.map(({ name }) => name), unsortedBrain.name]
      : [],
    need,
  );
}

export interface NoteGroup {
  /** Stays the same while the group exists. */
  key: string;
  label: string;
  /** The label, with a mark when two groups share it. */
  name: string;
  note_ids: string[];
}

/**
 * A file is its own group. Notes saved by hand have one source each, so they
 * share a group by their label.
 */
export const groupKey = ({ source_id, label, manual }: CitedNote) =>
  manual ? `label:${nameKey(label)}` : source_id;

/**
 * Groups notes by the file or label they came from, largest group first. Notes
 * keep the order of the rows.
 */
export function groupNotes(rows: readonly CitedNote[]): NoteGroup[] {
  const groups = new Map<
    string,
    { suffix: string; notes: Set<string>; labels: Map<string, number> }
  >();
  for (const row of rows) {
    const { note_id, source_id, label, manual } = row;
    const key = groupKey(row);
    const group = groups.get(key) ?? {
      suffix: manual ? 'saved notes' : source_id.slice(0, 8),
      notes: new Set(),
      labels: new Map(),
    };
    groups.set(key, group);
    group.notes.add(note_id);
    const shown = oneLine(label);
    group.labels.set(shown, (group.labels.get(shown) ?? 0) + 1);
  }
  const named = [...groups].map(([key, { suffix, notes, labels }]) => ({
    key,
    suffix,
    // Show the spelling that is used most.
    label: [...labels].sort(
      ([a, x], [b, y]) => y - x || (a < b ? -1 : 1),
    )[0][0],
    note_ids: [...notes],
  }));
  const uses = new Map<string, number>();
  for (const { label } of named)
    uses.set(nameKey(label), (uses.get(nameKey(label)) ?? 0) + 1);
  return named
    .map(({ key, suffix, label, note_ids }) => ({
      key,
      label,
      name: uses.get(nameKey(label))! > 1 ? `${label} [${suffix}]` : label,
      note_ids,
    }))
    .sort(
      (a, b) =>
        b.note_ids.length - a.note_ids.length ||
        a.name.localeCompare(b.name, 'en') ||
        (a.key < b.key ? -1 : 1),
    );
}

// Every run of three characters, which survives small spelling mistakes.
function pieces(text: string) {
  const padded = `  ${nameKey(text)} `;
  return new Set(
    Array.from({ length: padded.length - 2 }, (_, i) => padded.slice(i, i + 3)),
  );
}

function likeness(a: Set<string>, b: Set<string>) {
  const shared = [...a].filter((piece) => b.has(piece)).length;
  return (2 * shared) / (a.size + b.size);
}

export function findGroup(groups: readonly NoteGroup[], name: string) {
  const key = nameKey(name);
  const exact = groups.find((group) => nameKey(group.name) === key);
  if (exact) return exact;
  const shared = groups.filter(({ label }) => nameKey(label) === key);
  if (shared.length)
    throw new AmbiguousGroupError(shared.map(({ name }) => name));
  const wanted = pieces(name);
  throw new UnknownGroupError(
    groups
      .map((group) => ({
        name: group.name,
        score: likeness(wanted, pieces(group.name)),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ name }) => name),
  );
}

export function loadMainBrainMap({ pool }: { pool: Pool }) {
  return withBrainRead(pool, async (db) => {
    const brains = await readMainBrains(db);
    if (!brains.length) return null;
    const counts = await countMainBrainNotes(db);
    const note_count = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const listed = brains.map(({ id, name, description }) => ({
      name,
      description,
      note_count: counts.get(id) ?? 0,
    }));
    return {
      brains: listed,
      unsorted_count:
        note_count - listed.reduce((sum, { note_count: n }) => sum + n, 0),
      note_count,
    };
  });
}

/** Notes per reply when one group is read. */
export const groupPageLimit = 40;
const brainPageLimit = 50;

// A cursor names the last item that was shown, and belongs to one list.
const cursorFor = (list: string, key: string) =>
  createHash('sha256')
    .update(JSON.stringify([list, key]))
    .digest('base64url')
    .slice(0, 22);

function pageOf<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  list: string,
  cursor: string | undefined,
  limit: number,
) {
  const start =
    cursor === undefined
      ? 0
      : items.findIndex((item) => cursorFor(list, keyOf(item)) === cursor) + 1;
  if (cursor !== undefined && !start)
    throw new BrainInputError('Invalid page cursor.');
  const page = items.slice(start, start + limit);
  return {
    page,
    next_cursor:
      start + limit < items.length
        ? cursorFor(list, keyOf(page.at(-1)!))
        : null,
  };
}

export interface OpenMainBrainInput {
  main_brain: string;
  group?: string;
  cursor?: string;
  limit?: number;
}

export interface MainBrainGroups {
  brain: { name: string; description: string | null };
  note_count: number;
  group_count: number;
  groups: { name: string; note_count: number }[];
  next_cursor: string | null;
}
export interface MainBrainGroupNotes {
  brain: MainBrainGroups['brain'];
  group: { name: string; note_count: number };
  notes: (Evidence & { text: string; heading: string | null })[];
  next_cursor: string | null;
}

/** Lists the files and projects of a main brain, or the notes of one of them. */
export function openMainBrain(
  { main_brain, group: groupName, cursor, limit }: OpenMainBrainInput,
  { pool }: { pool: Pool },
): Promise<MainBrainGroups | MainBrainGroupNotes> {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
    throw new BrainInputError('Limit must be a positive integer.');
  return withBrainRead(pool, async (db) => {
    const { id, name, description } = chooseMainBrain(
      await readMainBrains(db),
      main_brain,
    );
    const brain = { name, description };
    const rows = await readCitedNotes(db, id);
    const groups = groupNotes(rows);
    if (groupName === undefined) {
      const { page, next_cursor } = pageOf(
        groups,
        ({ key }) => key,
        id,
        cursor,
        Math.min(limit ?? brainPageLimit, brainPageLimit),
      );
      return {
        brain,
        note_count: new Set(rows.map(({ note_id }) => note_id)).size,
        group_count: groups.length,
        groups: page.map(({ name, note_ids }) => ({
          name,
          note_count: note_ids.length,
        })),
        next_cursor,
      };
    }
    const group = findGroup(groups, groupName);
    const { page, next_cursor } = pageOf(
      group.note_ids,
      (noteId) => noteId,
      `${id} ${group.key}`,
      cursor,
      Math.min(limit ?? groupPageLimit, groupPageLimit),
    );
    // A merged note can also stand in other files. Show its place in this one.
    const headings = new Map<string, string | null>();
    for (const row of rows)
      if (groupKey(row) === group.key && !headings.has(row.note_id))
        headings.set(row.note_id, row.heading ?? null);
    const texts = await loadNoteTexts(db, page);
    const evidence = await loadResultEvidence(db, page, {
      layer: 'main',
      id,
    });
    return {
      brain,
      group: { name: group.name, note_count: group.note_ids.length },
      notes: page.map((noteId) => ({
        ...evidence.get(noteId)!,
        text: texts.get(noteId)!,
        heading: headings.get(noteId)!,
      })),
      next_cursor,
    };
  });
}

/** Where the notes of one saved chunk are now. Undefined without main brains. */
export async function readChunkMainBrains(pool: Pool, chunkId: string) {
  const brains = await readMainBrains(pool);
  if (!brains.length) return undefined;
  const { rows } = await pool.query<{ id: string | null; notes: number }>(
    `SELECT m.main_brain_id AS id,count(DISTINCT p.note_id)::int AS notes
     FROM engram.note_provenance p
     JOIN engram.memory_notes n ON n.id=p.note_id AND n.creation_method<>'merged'
     LEFT JOIN engram.note_main_brains m ON m.note_id=p.note_id
     WHERE p.chunk_id=$1 GROUP BY 1`,
    [chunkId],
  );
  return [...brains, { id: null, name: unsortedBrain.name }].flatMap(
    ({ id, name }) => {
      const found = rows.find((row) => row.id === id);
      return found ? [{ name, note_count: found.notes }] : [];
    },
  );
}

/** The chosen ID for each name. Null means Unsorted, undefined no choice. */
export async function resolveMainBrains(
  pool: Pool,
  names: readonly (string | undefined)[],
) {
  if (names.every((name) => name === undefined))
    return names.map(() => undefined);
  const brains = await readMainBrains(pool);
  return names.map((name) => {
    if (name === undefined) return undefined;
    const { id } = chooseMainBrain(brains, name);
    return id === unsortedBrain.id ? null : id;
  });
}
