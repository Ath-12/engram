import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import { IngestError } from './ingest.ts';
import { LlmProviderError } from './provider.ts';
import { SourceLifecycleError } from './source-lifecycle.ts';
import {
  formatRetireError,
  runSourceRetireCli,
} from '../../../scripts/source-retire.mts';
import {
  formatCorrectError,
  runSourceCorrectCli,
} from '../../../scripts/source-correct.mts';

const cwd = fileURLToPath(new URL('../../../', import.meta.url));
const id = 'cb154c68-2b29-4c48-81fe-48db0c28e3c0';
const newId = '92dbaafe-a03d-4b6b-a77f-65d12f8e71a1';
const retiredAt = new Date('2026-12-12T10:00:00Z');
const reason = 'Private reason marker';
const env = {
  DATABASE_URL:
    'postgresql://engram_app:private-password-marker@127.0.0.1:1/fixture',
  ENGRAM_IMPORT_ROOT: 'E:/private-absolute-path-marker',
};
const retireArgs = ['--source-id', id, '--reason', reason];
const correctArgs = [
  '--previous-source-id',
  id,
  '--source-key',
  'private-key-marker',
  'private-file-marker.txt',
  '--reason',
  reason,
];
const loadEmbedder = async () => async () => [1];
const retireUsage =
  'Usage: pnpm source:retire --source-id <id> --reason "<text>".';
const correctUsage =
  'Usage: pnpm source:correct --previous-source-id <id> --source-key <key> <relative-path> --reason "<text>".';

test.each([
  { args: [] },
  { args: retireArgs.slice(0, 3) },
  { args: [...retireArgs, '--reason'] },
  { args: ['--wrong', ...retireArgs.slice(1)] },
  { args: ['--source-id', 'invalid-id', '--reason', reason] },
  { args: [...retireArgs.slice(0, 3), '  '] },
])('rejects invalid retirement arguments (%j)', async ({ args }) => {
  await expect(
    runSourceRetireCli(args, {}).catch(formatRetireError),
  ).resolves.toBe(retireUsage);
});

test.each([
  { args: [] },
  { args: correctArgs.slice(0, 6) },
  { args: [...correctArgs, '--source-key'] },
  { args: ['--wrong', ...correctArgs.slice(1)] },
  { args: ['--previous-source-id', 'invalid-id', ...correctArgs.slice(2)] },
  { args: [...correctArgs.slice(0, 3), ' ', ...correctArgs.slice(4)] },
  {
    args: [
      ...correctArgs.slice(0, 4),
      'C:/private-path-marker.txt',
      ...correctArgs.slice(5),
    ],
  },
  { args: [...correctArgs.slice(0, 6), ' '] },
])('rejects invalid correction arguments (%j)', async ({ args }) => {
  await expect(
    runSourceCorrectCli(args, {}).catch(formatCorrectError),
  ).resolves.toBe(correctUsage);
});

test('retire prints the ID and time and closes the pool', async () => {
  const write = vi.fn();
  const close = vi.fn().mockResolvedValue(undefined);
  await runSourceRetireCli(retireArgs, env, write, async (input, { pool }) => {
    expect(input).toEqual({ sourceId: id, reason });
    pool.end = close;
    return { sourceId: id, retiredAt, reason };
  });
  expect(write.mock.calls).toEqual([
    [`Retired source ${id} | retired at 2026-12-12T10:00:00.000Z`],
  ]);
  expect(close).toHaveBeenCalledOnce();
});

test.each(['complete', 'processing'] as const)(
  'correct prints safe %s output and closes the pool',
  async (status) => {
    const write = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    await runSourceCorrectCli(
      correctArgs,
      env,
      write,
      async (input, { pool }) => {
        expect(input).toEqual({
          previousSourceId: id,
          sourceKey: correctArgs[3],
          relativePath: correctArgs[4],
          importRoot: env.ENGRAM_IMPORT_ROOT,
          reason,
        });
        pool.end = close;
        return {
          sourceId: newId,
          status,
          originalTokens: 31,
          completedChunks: 2,
          noteCount: 3,
          reused: false,
          providerCalls: 2,
          flaggedChunks: 0,
          keptNotes: 3,
          droppedNotes: { ambiguous_quote: 1 },
          unusableAnswers: 0,
          retiredAt: status === 'complete' ? retiredAt : null,
        };
      },
      loadEmbedder,
    );
    const date =
      status === 'complete' ? ' | retired at 2026-12-12T10:00:00.000Z' : '';
    expect(write.mock.calls).toEqual([
      [
        `Predecessor ${id} | ${status} | source ${newId} | chunks 2 | notes 3 | original tokens 31 | provider calls this run 2${date}`,
      ],
      ['Notes this run | kept 3 | dropped 1 | ambiguous_quote 1'],
    ]);
    expect(close).toHaveBeenCalledOnce();
  },
);

test('names the provider problem that stopped a correction', () => {
  const failed = (code: 'providers_exhausted' | 'auth', status: number) => {
    const cause = new LlmProviderError(code, reason, false, [
      { provider: 'groq', status },
    ]);
    return formatCorrectError(
      new IngestError(newId, cause.resumable, reason, { cause }),
    );
  };
  expect(failed('providers_exhausted', 429)).toBe(
    `Staged source ${newId}. Correction interrupted before publication: Groq limit (429). Retry with the same arguments.`,
  );
  expect(failed('auth', 401)).toBe(
    `Staged source ${newId}. Correction failed: Groq access refused (401). Check the provider settings.`,
  );
});

test('checks the embedding model before a correction starts', async () => {
  const run = vi.fn();
  await expect(
    runSourceCorrectCli(correctArgs, env, vi.fn(), run).catch(
      formatCorrectError,
    ),
  ).resolves.toBe(
    'Correction failed. Embedding error: MODEL_CACHE_DIR must be set to an absolute directory path.',
  );
  expect(run).not.toHaveBeenCalled();
});

test('names a provider setting that stopped a correction', () => {
  const cause = new LlmProviderError('configuration', 'X_MODEL is required.');
  expect(
    formatCorrectError(new IngestError(newId, false, reason, { cause })),
  ).toBe(`Staged source ${newId}. Correction failed. X_MODEL is required.`);
});

test('formats only fixed errors and closes the pool on failures', async () => {
  const marker = `${reason} ${env.DATABASE_URL} ${env.ENGRAM_IMPORT_ROOT} upstream-error-marker`;
  const write = vi.fn();
  const close = vi.fn().mockResolvedValue(undefined);
  await expect(
    runSourceRetireCli(retireArgs, env, write, async (_, { pool }) => {
      pool.end = close;
      throw new SourceLifecycleError(marker);
    }).catch(formatRetireError),
  ).resolves.toBe(
    'Retirement rejected. Check the source version and retirement history.',
  );
  await expect(
    runSourceCorrectCli(
      correctArgs,
      env,
      write,
      async (_, { pool }) => {
        pool.end = close;
        throw new IngestError(marker, true, marker, {
          cause: new Error(marker),
        });
      },
      loadEmbedder,
    ).catch(formatCorrectError),
  ).resolves.toBe(
    'Correction interrupted before publication. Unexpected error. Retry with the same arguments.',
  );
  expect(formatCorrectError(new IngestError(newId, true, marker))).toBe(
    `Staged source ${newId}. Correction interrupted before publication. Retry with the same arguments.`,
  );
  expect(formatRetireError(new Error(marker))).toBe(
    'Retirement failed. Check the runtime configuration.',
  );
  expect(formatCorrectError(new Error(marker))).toBe(
    'Correction failed. Unexpected error.',
  );
  expect(write).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(2);
});

test.each([
  { command: 'source:retire', script: 'source-retire.mts', usage: retireUsage },
  {
    command: 'source:correct',
    script: 'source-correct.mts',
    usage: correctUsage,
  },
])(
  'executable $command sends only fixed usage to stderr',
  ({ command, script, usage }) => {
    const args = ['--wrong-flag', 'private-argument-marker'];
    const nodeResult = spawnSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--no-warnings',
        'scripts/' + script,
        ...args,
      ],
      { cwd, encoding: 'utf8' },
    );
    expect(nodeResult.error).toBeUndefined();
    expect(nodeResult.status).toBe(1);
    expect(nodeResult.stdout).toBe('');
    expect(nodeResult.stderr.trim()).toBe(usage);

    const pnpm = process.env.npm_execpath;
    expect(pnpm).toBeTruthy();
    const prefix = /\.[cm]?js$/i.test(pnpm!) ? [pnpm!] : [];
    const scriptResult = spawnSync(
      prefix.length ? process.execPath : pnpm!,
      [...prefix, command, ...args],
      {
        cwd,
        encoding: 'utf8',
      },
    );
    expect(scriptResult.error).toBeUndefined();
    expect(scriptResult.status).toBe(1);
    expect(scriptResult.stdout).toBe('');
    expect(scriptResult.stderr.trim()).toBe(usage);
  },
  15_000,
);
