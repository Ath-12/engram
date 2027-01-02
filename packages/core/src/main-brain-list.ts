import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from './ingest-store.ts';
import { nameKey, unsortedBrain } from './main-brains.ts';
import { countMainBrainNotes } from './search-store.ts';

/** The list cannot be applied. The message says why and may name a brain. */
export class MainBrainListError extends Error {}
export class MainBrainMigrationError extends Error {}

const limits = { name: 60, description: 200 };
const reserved = [nameKey(unsortedBrain.name), 'inbox'];

export interface ListedBrain {
  name: string;
  /** From "New name (was Old name)". */
  previousName?: string;
  description: string;
}
export interface StoredMainBrain {
  id: string;
  name: string;
  description: string;
  removed: boolean;
  notes: number;
}

/** Reads one "Name: description" per line. The order of the lines counts. */
export function parseMainBrainList(text: string): ListedBrain[] {
  const brains: ListedBrain[] = [];
  const seen = new Set<string>();
  const lines = text.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const fail = (problem: string) =>
      new MainBrainListError(`Line ${index + 1}: ${problem}`);
    const colon = line.indexOf(':');
    const description = line.slice(colon + 1).trim();
    const title = line.slice(0, Math.max(colon, 0)).trim();
    const rename = /^(.+?)\s*\(was\s+(.+)\)$/iu.exec(title);
    const name = rename?.[1] ?? title;
    if (!name || !description) throw fail('write it as "Name: description".');
    if (/\p{C}/u.test(line.replaceAll('\t', ' ')))
      throw fail('it holds a hidden character.');
    for (const [field, value] of Object.entries({ name, description }))
      if (value.length > limits[field as keyof typeof limits])
        throw fail(
          `the ${field} has more than ${limits[field as keyof typeof limits]} characters.`,
        );
    const key = nameKey(name);
    if (reserved.includes(key)) throw fail(`"${name}" is a reserved name.`);
    if (seen.has(key)) throw fail(`"${name}" is listed twice.`);
    seen.add(key);
    brains.push({
      name,
      ...(rename && { previousName: rename[2].trim() }),
      description,
    });
  }
  if (!brains.length)
    throw new MainBrainListError('The list has no main brain.');
  return brains;
}

/** Compares a list with the stored brains, given in their order. */
export function planMainBrainList(
  stored: readonly StoredMainBrain[],
  list: readonly ListedBrain[],
) {
  const active = stored.filter(({ removed }) => !removed);
  const find = (brains: readonly StoredMainBrain[], name: string) =>
    brains.find((brain) => nameKey(brain.name) === nameKey(name));
  const old = list.map(({ name, previousName }) => {
    if (previousName === undefined) return find(active, name);
    const before = find(active, previousName);
    const now = find(active, name);
    if (!before) {
      // The same list was applied before, so the rename is done.
      if (now) return now;
      throw new MainBrainListError(
        `There is no main brain "${previousName}" to rename.`,
      );
    }
    // Applying such a list twice would move the notes a second time.
    if (now && now !== before)
      throw new MainBrainListError(
        `There is already a main brain "${name}". Apply a list that renames or deletes it first.`,
      );
    return before;
  });
  if (new Set(old.filter(Boolean)).size < old.filter(Boolean).length)
    throw new MainBrainListError('Two lines mean the same main brain.');

  const added: string[] = [];
  const restored: { name: string; notes: number }[] = [];
  const renamed: { from: string; to: string }[] = [];
  const described: string[] = [];
  const brains = list.map(({ name, description }, index) => {
    const brain = old[index];
    if (!brain) {
      const removed = find(
        stored.filter((other) => other.removed),
        name,
      );
      if (removed) restored.push({ name, notes: removed.notes });
      else added.push(name);
      return { id: removed?.id ?? null, name, description };
    }
    if (brain.name !== name) renamed.push({ from: brain.name, to: name });
    if (brain.description !== description) described.push(name);
    return { id: brain.id, name, description };
  });
  const kept = new Set(old);
  const deleted = active
    .filter((brain) => !kept.has(brain))
    .map(({ id, name, notes }) => ({ id, name, notes }));
  const order = (ids: (string | null)[]) => ids.filter(Boolean).join();
  const reordered =
    order(active.filter((brain) => kept.has(brain)).map(({ id }) => id)) !==
    order(old.map((brain) => brain?.id ?? null));
  return {
    brains,
    added,
    restored,
    renamed,
    described,
    reordered,
    deleted,
    changed:
      [added, restored, renamed, described, deleted].some(
        ({ length }) => length,
      ) || reordered,
  };
}

/** Runs one main brain command at a time. */
export function withMainBrainLock<T>(
  pool: Pool,
  work: (db: PoolClient) => Promise<T>,
) {
  return withTransaction(pool, async (db) => {
    const {
      rows: [{ ready }],
    } = await db.query<{ ready: boolean }>(
      "SELECT to_regclass('engram.main_brains') IS NOT NULL AS ready",
    );
    if (!ready) throw new MainBrainMigrationError();
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('engram.main_brains',0))",
    );
    return work(db);
  });
}

/** Reads what only the search role may see, then returns to the app role. */
export async function asSearchRole<T>(db: PoolClient, read: () => Promise<T>) {
  await db.query('SET LOCAL ROLE engram_search');
  const result = await read();
  await db.query('SET LOCAL ROLE NONE');
  return result;
}

/**
 * Compares a list with the library and applies it when run is set. Nothing is
 * applied while a main brain that holds notes would be deleted without leave.
 */
export function applyMainBrainList(
  list: readonly ListedBrain[],
  { run, allowDelete }: { run: boolean; allowDelete: boolean },
  { pool }: { pool: Pool },
) {
  return withMainBrainLock(pool, async (db) => {
    const counts = await asSearchRole(db, () => countMainBrainNotes(db));
    const { rows } = await db.query<Omit<StoredMainBrain, 'notes'>>(
      `SELECT id,name,description,removed_at IS NOT NULL AS removed
       FROM engram.main_brains ORDER BY removed_at DESC NULLS FIRST,position,id`,
    );
    const plan = planMainBrainList(
      rows.map((brain) => ({ ...brain, notes: counts.get(brain.id) ?? 0 })),
      list,
    );
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const listed = plan.brains.map(({ id, name, description }) => ({
      name,
      description,
      note_count: counts.get(id ?? '') ?? 0,
    }));
    const needsLeave =
      !allowDelete && plan.deleted.some(({ notes }) => notes > 0);
    const applied = run && plan.changed && !needsLeave;
    if (applied) {
      await db.query(
        'UPDATE engram.main_brains SET removed_at=now() WHERE id=ANY($1::uuid[])',
        [plan.deleted.map(({ id }) => id)],
      );
      for (const [index, { id, name, description }] of plan.brains.entries())
        await db.query(
          id
            ? `UPDATE engram.main_brains
               SET name=$2,description=$3,position=$4,removed_at=NULL WHERE id=$1`
            : 'INSERT INTO engram.main_brains(id,name,description,position) VALUES($1,$2,$3,$4)',
          [id ?? randomUUID(), name, description, index + 1],
        );
    }
    return {
      ...plan,
      applied,
      needsLeave,
      /** What an AI reads after this list is applied. */
      map: {
        brains: listed,
        unsorted_count:
          total - listed.reduce((sum, { note_count }) => sum + note_count, 0),
        note_count: total,
      },
    };
  });
}
