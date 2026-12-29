import { pathToFileURL } from 'node:url';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  countLostNotes,
  LostNotesViewMissingError,
  type RepairCounts,
} from '../packages/core/src/lost-notes.ts';

class LostNotesArgumentsError extends Error {}
class LostNotesConfigurationError extends Error {}

function formatRepairs(repairs: RepairCounts): string[] {
  const { repairedChunks, addedNotes, droppedNotes } = repairs;
  const { unusableChunks, remainingChunks } = repairs;
  return [
    ...(repairedChunks
      ? [
          `Repaired chunks ${repairedChunks} | notes added ${addedNotes} | dropped again ${droppedNotes}`,
        ]
      : []),
    ...(unusableChunks
      ? [`Tried without a usable answer ${unusableChunks}`]
      : []),
    `Chunks left to repair ${remainingChunks}${
      remainingChunks ? '. Run pnpm notes:repair to check them.' : ''
    }`,
  ];
}

function formatLostNotes({
  rows,
  repairs,
}: Awaited<ReturnType<typeof countLostNotes>>): string[] {
  for (const { reason, droppedNotes, affectedChunks, retryableNotes } of rows)
    if (
      !/^[a-z_]+$/u.test(reason) ||
      ![droppedNotes, affectedChunks, retryableNotes].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    )
      throw new Error('Unexpected count.');

  const total = rows.find(({ reason }) => reason === 'total');
  if (!total) throw new Error('Missing total.');
  if (!total.affectedChunks) return ['No dropped notes recorded.'];

  const reasons = rows
    .filter(({ droppedNotes, reason }) => droppedNotes && reason !== 'total')
    .sort(
      (a, b) =>
        b.droppedNotes - a.droppedNotes || a.reason.localeCompare(b.reason),
    );
  const unusable = rows.find(({ reason }) => reason === 'invalid_output');
  const quoteProblems = reasons
    .filter(({ reason }) =>
      /^(?:quote_not_found|ambiguous_quote)$/u.test(reason),
    )
    .reduce((sum, { droppedNotes }) => sum + droppedNotes, 0);
  return [
    `Dropped notes ${total.droppedNotes} | chunks affected ${total.affectedChunks}`,
    ...reasons.map(
      ({ reason, droppedNotes, affectedChunks }) =>
        `${reason} ${droppedNotes} | chunks ${affectedChunks}`,
    ),
    ...(unusable
      ? [`Chunks without a usable answer ${unusable.affectedChunks}`]
      : []),
    `Quote problems ${quoteProblems} | enough saved data to retry ${total.retryableNotes}`,
    ...(repairs
      ? formatRepairs(repairs)
      : total.retryableNotes < quoteProblems
        ? [
            'Old records hold no text. Run pnpm db:migrate, then pnpm notes:repair to look for these notes again.',
          ]
        : []),
  ];
}

export async function runLostNotesCli(
  args: string[],
  env: Record<string, string | undefined> = process.env,
  write: (line: string) => void = (line) => console.log(line),
  run = countLostNotes,
) {
  if (args.length) throw new LostNotesArgumentsError();
  if (!env.DATABASE_URL?.trim()) throw new LostNotesConfigurationError();
  const pool = createIngestPool(env);
  try {
    for (const line of formatLostNotes(await run({ pool }))) write(line);
  } finally {
    await pool.end();
  }
}

export function formatLostNotesError(error: unknown): string {
  if (error instanceof LostNotesViewMissingError)
    return 'run pnpm db:migrate first';
  if (error instanceof LostNotesArgumentsError) return 'Usage: pnpm notes:lost';
  if (error instanceof LostNotesConfigurationError)
    return 'Set DATABASE_URL to the Engram app connection.';
  return 'Could not count dropped notes. Check the runtime configuration.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runLostNotesCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatLostNotesError(error));
    process.exitCode = 1;
  });
}
