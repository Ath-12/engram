import { isAbsolute, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatImportCounts, formatNoteOutcome } from './ingest.mts';
import { loadLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { describeFailure } from '../packages/core/src/failure.ts';
import {
  CorrectionEmbeddingMismatchError,
  createIngestPool,
  EmptyCorrectionError,
} from '../packages/core/src/ingest-store.ts';
import {
  correctSource,
  ImportInputError,
  IngestError,
} from '../packages/core/src/ingest.ts';
import { ImportFileVerificationError } from '../packages/core/src/open-file-path.ts';
import {
  createImportProvider,
  describeProviderFailure,
} from '../packages/core/src/provider.ts';
import { SourceInputError } from '../packages/core/src/source.ts';
import {
  sourceIdPattern,
  SourceLifecycleError,
} from '../packages/core/src/source-lifecycle.ts';

class CorrectArgumentsError extends Error {}
class CorrectRootError extends Error {}
class CorrectDatabaseError extends Error {}

export async function runSourceCorrectCli(
  args: string[],
  env = process.env,
  write = (line: string) => console.log(line),
  run = correctSource,
  loadEmbedder = loadLocalEmbedder,
) {
  const [
    previousFlag,
    previousSourceId,
    sourceFlag,
    sourceKey,
    relativePath,
    reasonFlag,
    reason,
  ] = args;
  if (
    args.length !== 7 ||
    previousFlag !== '--previous-source-id' ||
    !sourceIdPattern.test(previousSourceId) ||
    sourceFlag !== '--source-key' ||
    !sourceKey.trim() ||
    sourceKey.startsWith('--') ||
    !relativePath.trim() ||
    relativePath.startsWith('--') ||
    isAbsolute(relativePath) ||
    win32.isAbsolute(relativePath) ||
    reasonFlag !== '--reason' ||
    !reason.trim() ||
    reason.startsWith('--')
  )
    throw new CorrectArgumentsError();
  const importRoot = env.ENGRAM_IMPORT_ROOT?.trim();
  if (!importRoot) throw new CorrectRootError();
  if (!env.DATABASE_URL?.trim()) throw new CorrectDatabaseError();
  const embed = await loadEmbedder(env.MODEL_CACHE_DIR);

  const pool = createIngestPool(env);
  try {
    const result = await run(
      { previousSourceId, sourceKey, relativePath, importRoot, reason },
      {
        pool,
        embed,
        createProvider: () =>
          createImportProvider(env, { onAttempt: () => {} }),
      },
    );
    const retirement = result.retiredAt
      ? ` | retired at ${result.retiredAt.toISOString()}`
      : '';
    write(
      `Predecessor ${previousSourceId} | ${formatImportCounts(result)}${retirement}`,
    );
    write(formatNoteOutcome(result));
  } finally {
    await pool.end();
  }
}

export function formatCorrectError(error: unknown): string {
  if (error instanceof CorrectArgumentsError)
    return 'Usage: pnpm source:correct --previous-source-id <id> --source-key <key> <relative-path> --reason "<text>".';
  if (error instanceof CorrectRootError)
    return 'Set ENGRAM_IMPORT_ROOT to an accessible import directory.';
  if (error instanceof CorrectDatabaseError)
    return 'Set DATABASE_URL to the Engram app connection.';
  if (
    error instanceof ImportInputError ||
    error instanceof SourceInputError ||
    error instanceof ImportFileVerificationError
  )
    return 'Select an accessible UTF-8 .md or .txt file inside ENGRAM_IMPORT_ROOT.';
  if (error instanceof SourceLifecycleError)
    return 'Correction rejected. Check the predecessor, source key, file version and correction history.';
  if (error instanceof IngestError) {
    const staged = sourceIdPattern.test(error.sourceId)
      ? `Staged source ${error.sourceId}. `
      : '';
    if (error.cause instanceof CorrectionEmbeddingMismatchError)
      return `${staged}The replacement needs an active embedding matching the search configuration before a retry can succeed.`;
    const failure = describeProviderFailure(error.cause);
    if (error.retryable) {
      const cause = failure
        ? `: ${failure}.`
        : error.cause instanceof Error
          ? `. ${describeFailure(error.cause)}`
          : '.';
      return `${staged}Correction interrupted before publication${cause} Retry with the same arguments.`;
    }
    if (failure)
      return `${staged}Correction failed: ${failure}. Check the provider settings.`;
    if (error.cause instanceof EmptyCorrectionError)
      return `${staged}Correction has no searchable notes. Select a replacement with usable content.`;
    return `${staged}Correction failed. ${describeFailure(error.cause)}`;
  }
  return `Correction failed. ${describeFailure(error)}`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runSourceCorrectCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatCorrectError(error));
    process.exitCode = 1;
  });
}
