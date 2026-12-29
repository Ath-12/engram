import type { Pool } from 'pg';
import { expect, test, vi } from 'vitest';
import {
  formatLostNotesError,
  runLostNotesCli,
} from '../../../scripts/notes-lost.mts';
import {
  countLostNotes,
  type LostNoteCount,
  type RepairCounts,
} from './lost-notes.ts';

const env = { DATABASE_URL: 'postgres://engram_app:hidden@127.0.0.1/unused' };
const row = (
  reason: string,
  droppedNotes: number,
  affectedChunks: number,
  retryableNotes = 0,
): LostNoteCount => ({ reason, droppedNotes, affectedChunks, retryableNotes });

async function output(rows: LostNoteCount[], repairs?: RepairCounts) {
  const lines: string[] = [];
  await runLostNotesCli(
    [],
    env,
    (line) => lines.push(line),
    async () => ({ rows, repairs }),
  );
  return lines;
}

test('prints counts by reason and says old records cannot be retried', async () => {
  await expect(
    output([
      row('clutter', 2, 2),
      row('total', 9, 7),
      row('ambiguous_quote', 1, 1),
      row('quote_not_found', 6, 4),
      row('invalid_output', 0, 1),
    ]),
  ).resolves.toEqual([
    'Dropped notes 9 | chunks affected 7',
    'quote_not_found 6 | chunks 4',
    'clutter 2 | chunks 2',
    'ambiguous_quote 1 | chunks 1',
    'Chunks without a usable answer 1',
    'Quote problems 7 | enough saved data to retry 0',
    'Old records hold no text. Run pnpm db:migrate, then pnpm notes:repair to look for these notes again.',
  ]);
});

test('shows repaired chunks beside the unchanged history', async () => {
  const rows = [row('total', 9, 7), row('quote_not_found', 9, 7)];
  const repairs = {
    repairedChunks: 4,
    addedNotes: 11,
    droppedNotes: 2,
    unusableChunks: 1,
    remainingChunks: 2,
  };
  const lines = await output(rows, repairs);
  expect(lines.slice(0, 2)).toEqual([
    'Dropped notes 9 | chunks affected 7',
    'quote_not_found 9 | chunks 7',
  ]);
  expect(lines.slice(3)).toEqual([
    'Repaired chunks 4 | notes added 11 | dropped again 2',
    'Tried without a usable answer 1',
    'Chunks left to repair 2. Run pnpm notes:repair to check them.',
  ]);
  const done = { ...repairs, unusableChunks: 0, remainingChunks: 0 };
  expect((await output(rows, done)).slice(3)).toEqual([
    'Repaired chunks 4 | notes added 11 | dropped again 2',
    'Chunks left to repair 0',
  ]);
});

test('omits re-import advice when every quote problem can be retried', async () => {
  const lines = await output([
    row('total', 2, 1, 2),
    row('quote_not_found', 2, 1, 2),
  ]);
  expect(lines.at(-1)).toBe('Quote problems 2 | enough saved data to retry 2');
});

test('reports an empty library plainly', async () => {
  await expect(output([row('total', 0, 0)])).resolves.toEqual([
    'No dropped notes recorded.',
  ]);
});

test('refuses unexpected reason text instead of printing it', async () => {
  await expect(
    output([row('total', 1, 1), row('Private text', 1, 1)]),
  ).rejects.toThrow();
});

test('says only to migrate when the view is missing', async () => {
  const pool = {
    query: vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('relation is missing'), { code: '42P01' }),
      ),
  } as unknown as Pool;
  const error = await countLostNotes({ pool }).catch((e: unknown) => e);
  expect(formatLostNotesError(error)).toBe('run pnpm db:migrate first');
});

test('hides connection details in other failures', async () => {
  await expect(runLostNotesCli(['extra'], env)).rejects.toSatisfy(
    (e) => formatLostNotesError(e) === 'Usage: pnpm notes:lost',
  );
  await expect(runLostNotesCli([], {})).rejects.toSatisfy(
    (e) =>
      formatLostNotesError(e) ===
      'Set DATABASE_URL to the Engram app connection.',
  );
  expect(formatLostNotesError(new Error(env.DATABASE_URL))).toBe(
    'Could not count dropped notes. Check the runtime configuration.',
  );
});
