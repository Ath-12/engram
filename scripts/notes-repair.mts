import { pathToFileURL } from 'node:url';
import { createLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import { ImportInputError } from '../packages/core/src/ingest.ts';
import {
  createImportProvider,
  describeProviderFailure,
  LlmProviderError,
} from '../packages/core/src/provider.ts';
import {
  checkRepairs,
  repairNotes,
  RepairMigrationMissingError,
  type RepairPlan,
  type RepairResult,
} from '../packages/core/src/repair.ts';

const defaultMaxChunks = 20;

class RepairArgumentsError extends Error {}
class RepairDatabaseError extends Error {}

function parseArguments([run, flag, value, ...extra]: string[]) {
  if (run === undefined) return undefined;
  const maxChunks = flag === undefined ? defaultMaxChunks : Number(value);
  if (
    run !== '--run' ||
    (flag !== undefined &&
      (flag !== '--max-chunks' || !/^[1-9]\d{0,3}$/u.test(value ?? ''))) ||
    maxChunks > 1000 ||
    extra.length
  )
    throw new RepairArgumentsError();
  return maxChunks;
}

function formatPlan(plan: RepairPlan) {
  const { files, chunks, missingFiles, missingChunks } = plan;
  return [
    'Check only. Nothing was changed and no provider was called.',
    ...(chunks + missingChunks
      ? [
          `Files to repair ${files} | chunks ${chunks}`,
          `Files missing or changed ${missingFiles} | chunks ${missingChunks}`,
        ]
      : ['No chunks need repair.']),
    ...(chunks
      ? [
          `Estimated provider calls ${chunks} to ${chunks * 2} | at most ${chunks * 3} per provider before length rewrites`,
          `Next: pnpm notes:repair --run --max-chunks ${defaultMaxChunks}`,
        ]
      : []),
  ];
}

function formatResult(result: RepairResult) {
  const reasons = Object.entries(result.droppedNotes).sort(
    ([a, x], [b, y]) => y - x || a.localeCompare(b),
  );
  const { stopped } = result;
  const cause =
    describeProviderFailure(stopped) ?? 'no provider could answer this run';
  return [
    [
      `Finished chunks ${result.finishedChunks}`,
      `notes added ${result.addedNotes}`,
      `already saved ${result.repeatedNotes}`,
      `dropped ${reasons.reduce((sum, [, count]) => sum + count, 0)}`,
      ...reasons.map(([reason, count]) => `${reason} ${count}`),
      ...(result.unusableAnswers
        ? [`chunks without a usable answer ${result.unusableAnswers}`]
        : []),
    ].join(' | '),
    `Chunks left ${result.chunksLeft} | in missing or changed files ${result.missingChunks}`,
    `Provider calls this run ${result.providerCalls}`,
    ...(result.skippedChunks
      ? [
          `Skipped chunks ${result.skippedChunks}. Another run was using them, or their file was retired.`,
        ]
      : []),
    ...(stopped
      ? [
          `Stopped: ${cause}. Finished chunks are saved. ${
            stopped.resumable
              ? 'Run the same command later to continue.'
              : 'Fix the provider settings before running it again.'
          }`,
        ]
      : []),
  ];
}

export async function runRepairCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  write: (line: string) => void = (line) => console.log(line),
  { check = checkRepairs, repair = repairNotes } = {},
): Promise<number> {
  const maxChunks = parseArguments(args);
  const importRoot = env.ENGRAM_IMPORT_ROOT?.trim();
  if (!importRoot) throw new ImportInputError('root');
  if (!env.DATABASE_URL?.trim()) throw new RepairDatabaseError();
  const provider =
    maxChunks && createImportProvider(env, { onAttempt: () => {} });
  const pool = createIngestPool(env);
  try {
    if (!provider) {
      for (const line of formatPlan(await check({ importRoot }, { pool })))
        write(line);
      return 0;
    }
    write(
      `Before repair: ${provider.destinations.join(' → ')} may receive the text of up to ${maxChunks} chunks and the notes already saved from them. Embeddings run locally.`,
    );
    const result = await repair(
      { importRoot, maxChunks },
      { pool, embed: createLocalEmbedder(), createProvider: () => provider },
    );
    for (const line of formatResult(result)) write(line);
    return result.stopped && !result.stopped.resumable ? 1 : 0;
  } finally {
    await pool.end();
  }
}

export function formatRepairError(error: unknown): string {
  if (error instanceof RepairMigrationMissingError)
    return 'run pnpm db:migrate first';
  if (error instanceof RepairArgumentsError)
    return 'Usage: pnpm notes:repair [--run [--max-chunks <1-1000>]]';
  if (error instanceof RepairDatabaseError)
    return 'Set DATABASE_URL to the Engram app connection.';
  // These messages are fixed text, or name only a setting.
  if (
    error instanceof ImportInputError ||
    (error instanceof LlmProviderError &&
      ['configuration', 'local_only'].includes(error.code))
  )
    return error.message;
  return 'Repair stopped. Finished chunks are saved. Check the runtime configuration.';
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runRepairCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error: unknown) => {
      console.error(formatRepairError(error));
      process.exitCode = 1;
    },
  );
}
