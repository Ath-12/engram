import { pathToFileURL } from 'node:url';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  resolveContradiction,
  ContradictionError,
} from '../packages/core/src/contradictions.ts';
import { sourceIdPattern } from '../packages/core/src/source-lifecycle.ts';

class ResolveArgumentsError extends Error {}
class ResolveConfigurationError extends Error {}

export async function runContradictionsResolveCli(
  args: string[],
  env = process.env,
  write = (line: string) => console.log(line),
  run = resolveContradiction,
) {
  const [flag, flagId, reasonFlag, reason] = args;
  if (
    args.length !== 4 ||
    flag !== '--flag-id' ||
    !sourceIdPattern.test(flagId) ||
    reasonFlag !== '--reason' ||
    !reason.trim() ||
    reason.startsWith('--')
  )
    throw new ResolveArgumentsError();
  if (!env.DATABASE_URL?.trim()) throw new ResolveConfigurationError();
  const pool = createIngestPool(env);
  try {
    const { id, resolvedAt } = await run({ flagId, reason }, { pool });
    if (id !== flagId.toLowerCase()) throw new Error();
    write(`Resolved ${id} | resolved at ${resolvedAt.toISOString()}`);
  } finally {
    await pool.end();
  }
}

export function formatResolveError(error: unknown) {
  if (error instanceof ResolveArgumentsError)
    return 'Usage: pnpm contradictions:resolve --flag-id <id> --reason "<text>"';
  if (error instanceof ResolveConfigurationError)
    return 'Set DATABASE_URL to the Engram app connection.';
  if (error instanceof ContradictionError)
    return 'Resolution rejected. Check the open flag and reason.';
  return 'Resolution failed. Check the runtime configuration.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runContradictionsResolveCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatResolveError(error));
    process.exitCode = 1;
  });
}
