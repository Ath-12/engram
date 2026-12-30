import { pathToFileURL } from 'node:url';
import { loadLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { describeFailure } from '../packages/core/src/failure.ts';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import { ImportInputError } from '../packages/core/src/ingest.ts';
import {
  createImportProvider,
  describeProviderFailure,
} from '../packages/core/src/provider.ts';
import {
  checkRepairs,
  repairNotes,
  RepairMigrationMissingError,
  RepairSourceError,
  type RepairPlan,
  type RepairResult,
  type RepairSource,
} from '../packages/core/src/repair.ts';

const defaultMaxChunks = 20;

class RepairArgumentsError extends Error {}
class RepairDatabaseError extends Error {}

function parseArguments([run, ...rest]: string[]) {
  if (run === undefined) return undefined;
  if (run !== '--run') throw new RepairArgumentsError();
  const options = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const [flag, value = ''] = rest.slice(i, i + 2);
    const valid =
      flag === '--max-chunks'
        ? /^[1-9]\d{0,3}$/u.test(value) && Number(value) <= 1000
        : flag === '--source' && /^[0-9a-f][0-9a-f-]{0,35}$/iu.test(value);
    if (!valid || options.has(flag)) throw new RepairArgumentsError();
    options.set(flag, value);
  }
  const sourcePrefix = options.get('--source')?.toLowerCase();
  return {
    maxChunks: Number(options.get('--max-chunks') ?? defaultMaxChunks),
    ...(sourcePrefix && { sourcePrefix }),
  };
}

// Labels are file names. Keep only that, without terminal control characters.
function formatLabel(label: string) {
  const name = label.split(/[\\/]/u).at(-1)!;
  return name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim() || 'unnamed';
}

function shortenIds(sources: readonly RepairSource[]) {
  let length = 8;
  const shorten = ({ id }: RepairSource) => id.slice(0, length);
  while (new Set(sources.map(shorten)).size < sources.length) length++;
  return shorten;
}

function formatPlan(plan: RepairPlan) {
  const { files, chunks, missingFiles, missingChunks } = plan;
  const sources = [...plan.sources].sort((a, b) => b.chunks - a.chunks);
  const shortId = shortenIds(sources);
  const largest = sources.find(({ missing }) => !missing);
  return [
    'Check only. Nothing was changed and no provider was called.',
    ...(chunks + missingChunks
      ? [
          `Files to repair ${files} | chunks ${chunks}`,
          `Files missing or changed ${missingFiles} | chunks ${missingChunks}`,
          'Files waiting, largest first (ID | chunks | file):',
          ...sources.map(
            (source) =>
              `  ${shortId(source)} | ${source.chunks} | ${formatLabel(source.label)}${source.missing ? ' (original missing or changed)' : ''}`,
          ),
        ]
      : ['No chunks need repair.']),
    ...(largest
      ? [
          `Estimated provider calls ${chunks} to ${chunks * 2} | at most ${chunks * 3} before length rewrites`,
          `Next: pnpm notes:repair --run --max-chunks ${defaultMaxChunks}`,
          `One file: pnpm notes:repair --run --source ${shortId(largest)} --max-chunks ${defaultMaxChunks}`,
        ]
      : []),
  ];
}

function formatResult(result: RepairResult, oneFile: boolean) {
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
    `Chunks left${oneFile ? ' in this file' : ''} ${result.chunksLeft} | in missing or changed files ${result.missingChunks}`,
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
  {
    check = checkRepairs,
    repair = repairNotes,
    loadEmbedder = loadLocalEmbedder,
  } = {},
): Promise<number> {
  const options = parseArguments(args);
  const importRoot = env.ENGRAM_IMPORT_ROOT?.trim();
  if (!importRoot) throw new ImportInputError('root');
  if (!env.DATABASE_URL?.trim()) throw new RepairDatabaseError();
  // Each chunk gets one try, so a weaker fallback must not use it up.
  const run = options && {
    ...options,
    provider: createImportProvider(env, {
      onAttempt: () => {},
      maxProviders: 1,
    }),
    embed: await loadEmbedder(env.MODEL_CACHE_DIR),
  };
  const pool = createIngestPool(env);
  try {
    if (!run) {
      for (const line of formatPlan(await check({ importRoot }, { pool })))
        write(line);
      return 0;
    }
    const { provider, embed, ...selection } = run;
    write(
      `Before repair: ${provider.destinations.join(' → ')} may receive the text of up to ${selection.maxChunks} chunks and the notes already saved from them. Embeddings run locally.`,
    );
    const result = await repair(
      { importRoot, ...selection },
      { pool, embed, createProvider: () => provider },
    );
    for (const line of formatResult(result, !!selection.sourcePrefix))
      write(line);
    return result.stopped && !result.stopped.resumable ? 1 : 0;
  } finally {
    await pool.end();
  }
}

export function formatRepairError(error: unknown): string {
  if (error instanceof RepairMigrationMissingError)
    return 'run pnpm db:migrate first';
  if (error instanceof RepairArgumentsError)
    return 'Usage: pnpm notes:repair [--run [--source <id prefix>] [--max-chunks <1-1000>]]';
  if (error instanceof RepairSourceError)
    return error.matches
      ? `That source ID matches ${error.matches} files. Use more of its characters.`
      : 'No file waiting for repair has that source ID. Run pnpm notes:repair to list them.';
  if (error instanceof RepairDatabaseError)
    return 'Set DATABASE_URL to the Engram app connection.';
  if (error instanceof ImportInputError) return error.message;
  return `Repair stopped. ${describeFailure(error)} Finished chunks are saved.`;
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
