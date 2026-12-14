import { pathToFileURL } from 'node:url';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  listOpenContradictions,
  type ContradictionSummary,
} from '../packages/core/src/contradictions.ts';
import { sourceIdPattern } from '../packages/core/src/source-lifecycle.ts';

class ListArgumentsError extends Error {}
class ListConfigurationError extends Error {}

export function formatContradictionSummary(row: ContradictionSummary) {
  if (
    ![row.id, row.leftId, row.rightId].every(
      (id) => typeof id === 'string' && sourceIdPattern.test(id),
    ) ||
    ![row.leftSources, row.rightSources].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    )
  )
    throw new Error();
  return `Open ${row.id} | notes ${row.leftId.slice(0, 8)} vs ${row.rightId.slice(0, 8)} | sources ${row.leftSources} vs ${row.rightSources}`;
}

export async function runContradictionsListCli(
  args: string[],
  env = process.env,
  write = (line: string) => console.log(line),
  run = listOpenContradictions,
) {
  if (args.length) throw new ListArgumentsError();
  if (!env.DATABASE_URL?.trim()) throw new ListConfigurationError();
  const pool = createIngestPool(env);
  try {
    const rows = await run({ pool });
    if (!rows.length) write('No open contradictions.');
    for (const row of rows) write(formatContradictionSummary(row));
  } finally {
    await pool.end();
  }
}

export function formatListError(error: unknown) {
  if (error instanceof ListArgumentsError)
    return 'Usage: pnpm contradictions:list';
  if (error instanceof ListConfigurationError)
    return 'Set DATABASE_URL to the Engram app connection.';
  return 'Could not list contradictions. Check the runtime configuration.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runContradictionsListCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatListError(error));
    process.exitCode = 1;
  });
}
