import { pathToFileURL } from 'node:url';
import {
  createImportProvider,
  describeProviderFailure,
  LlmProviderError,
} from '../packages/core/src/provider.ts';
import { loadLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { describeFailure } from '../packages/core/src/failure.ts';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import {
  ingestSource,
  IngestError,
  ImportInputError,
  type NoteOutcome,
} from '../packages/core/src/ingest.ts';
import { ImportFileVerificationError } from '../packages/core/src/open-file-path.ts';

export function formatDestinations(
  providers: readonly string[],
  databaseUrl: string,
) {
  const host = new URL(databaseUrl).hostname;
  const storage = host.endsWith('.neon.tech')
    ? 'Neon (' + host + ')'
    : 'Postgres (' + host + ')';
  return (
    'Before import: ' +
    providers.join(' → ') +
    ' may receive source chunks, which together can contain the entire file. Embeddings run locally. ' +
    storage +
    ' stores notes, vectors, source references, and counts.'
  );
}
export function formatImportCounts(
  result: Awaited<ReturnType<typeof ingestSource>>,
) {
  return [
    result.status,
    'source ' + result.sourceId,
    'chunks ' + result.completedChunks,
    'notes ' + result.noteCount,
    'original tokens ' + result.originalTokens,
    'provider calls this run ' + result.providerCalls,
  ].join(' | ');
}
export function formatNoteOutcome({
  reused,
  keptNotes,
  droppedNotes,
  unusableAnswers,
}: NoteOutcome & { reused: boolean }) {
  if (reused) return 'Already imported. No notes were processed this run.';
  const reasons = Object.entries(droppedNotes).sort(
    ([a, x], [b, y]) => y - x || a.localeCompare(b),
  );
  return [
    'Notes this run',
    'kept ' + keptNotes,
    'dropped ' + reasons.reduce((total, [, count]) => total + count, 0),
    ...reasons.map(([reason, count]) => reason + ' ' + count),
    ...(unusableAnswers
      ? ['chunks without a usable answer ' + unusableAnswers]
      : []),
  ].join(' | ');
}
export async function runIngestCli(
  args: string[],
  env = process.env,
  write = (line: string) => console.log(line),
  run = ingestSource,
  loadEmbedder = loadLocalEmbedder,
) {
  const [flag, sourceKey, relativePath] = args;
  if (
    args.length !== 3 ||
    flag !== '--source-key' ||
    !sourceKey?.trim() ||
    !relativePath?.trim()
  )
    throw new ImportInputError('arguments');
  if (!env.ENGRAM_IMPORT_ROOT?.trim()) throw new ImportInputError('root');
  if (!env.DATABASE_URL?.trim()) throw new ImportInputError('database');
  const provider = createImportProvider(env);
  const embed = await loadEmbedder(env.MODEL_CACHE_DIR);
  const pool = createIngestPool(env);
  try {
    write(formatDestinations(provider.destinations, env.DATABASE_URL));
    const result = await run(
      { sourceKey, relativePath, importRoot: env.ENGRAM_IMPORT_ROOT },
      { pool, embed, createProvider: () => provider },
    );
    write(
      formatImportCounts(result) + ' | flagged chunks ' + result.flaggedChunks,
    );
    write(formatNoteOutcome(result));
    if (result.flaggedChunks > 0)
      write('Flagged passages were not retried after checkpointing.');
  } finally {
    await pool.end();
  }
}

export function formatImportError(error: unknown): string {
  if (error instanceof IngestError) {
    const failure = describeProviderFailure(error.cause);
    const cause = failure
      ? ` Cause: ${failure}.`
      : error.cause instanceof Error &&
          !(error.cause instanceof LlmProviderError)
        ? ` ${describeFailure(error.cause)}`
        : '';
    return `Source ${error.sourceId}: ${error.message}${cause} Retryable: ${error.retryable}.`;
  }
  if (
    error instanceof ImportInputError ||
    error instanceof ImportFileVerificationError
  )
    return error.message;
  return `Import failed. ${describeFailure(error)}`;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runIngestCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(formatImportError(error));
    process.exitCode = 1;
  });
}
