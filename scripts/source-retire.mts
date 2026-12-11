import { pathToFileURL } from 'node:url';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  retireSource,
  sourceIdPattern,
  SourceLifecycleError,
} from '../packages/core/src/source-lifecycle.ts';

class RetireArgumentsError extends Error {}
class RetireConfigurationError extends Error {}

export async function runSourceRetireCli(
  args: string[],
  env = process.env,
  write = (line: string) => console.log(line),
  run = retireSource,
) {
  const [sourceFlag, sourceId, reasonFlag, reason] = args;
  if (
    args.length !== 4 ||
    sourceFlag !== '--source-id' ||
    !sourceIdPattern.test(sourceId) ||
    reasonFlag !== '--reason' ||
    !reason.trim() ||
    reason.startsWith('--')
  )
    throw new RetireArgumentsError();
  if (!env.DATABASE_URL?.trim()) throw new RetireConfigurationError();

  const pool = createIngestPool(env);
  try {
    const result = await run({ sourceId, reason }, { pool });
    write(
      `Retired source ${result.sourceId} | retired at ${result.retiredAt.toISOString()}`,
    );
  } finally {
    await pool.end();
  }
}

export function formatRetireError(error: unknown): string {
  if (error instanceof RetireArgumentsError)
    return 'Usage: pnpm source:retire --source-id <id> --reason "<text>".';
  if (error instanceof RetireConfigurationError)
    return 'Set DATABASE_URL to the Engram app connection.';
  if (error instanceof SourceLifecycleError)
    return 'Retirement rejected. Check the source version and retirement history.';
  return 'Retirement failed. Check the runtime configuration.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runSourceRetireCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatRetireError(error));
    process.exitCode = 1;
  });
}
