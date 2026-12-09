import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createLlmProvider,
  LlmProviderError,
  type GenerateRequest,
} from '../packages/core/src/index.ts';
import { runDistillationSmoke } from '../scripts/distil-smoke.mts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    readFile: vi.fn((file: string | URL, encoding?: 'utf8') => {
      if (file instanceof URL && file.pathname.endsWith('/.env.local')) {
        return Promise.resolve(
          'LLM_PROVIDERS=fake_from_file\nTEST_SETTING=file-only',
        );
      }
      return fs.readFile(file, encoding);
    }),
  };
});

vi.mock('../packages/core/src/index.ts', async (importOriginal) => {
  const core =
    await importOriginal<typeof import('../packages/core/src/index.ts')>();
  return { ...core, createLlmProvider: vi.fn() };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

test('uses the fixed fixture and prints a cited note plus partial-response diagnostics', async () => {
  const note = {
    text: 'Name a specific problem in the subject for first-time outreach.',
    supportingQuote:
      'For first-time outreach to a potential client, name one specific problem the recipient has in the subject line.',
  };
  vi.mocked(createLlmProvider).mockReturnValue({
    async generate<T>(request: GenerateRequest<T>) {
      return {
        value: request.validate([
          note,
          { text: 'A made-up claim.', supportingQuote: 'Fabricated line.' },
        ]),
        provider: 'fake_from_process',
        model: 'fixture-model',
      };
    },
  });
  await expect(
    runDistillationSmoke({ LLM_PROVIDERS: 'fake_from_process' }),
  ).resolves.toBe(0);
  expect(createLlmProvider).toHaveBeenCalledWith(
    {
      LLM_PROVIDERS: 'fake_from_process',
      TEST_SETTING: 'file-only',
    },
    expect.anything(),
  );
  const logged = vi.mocked(console.log).mock.calls;
  expect(logged).toHaveLength(1);
  expect(JSON.parse(String(logged[0][0]))).toMatchObject({
    ...note,
    provider: 'fake_from_process',
    model: 'fixture-model',
    citation: {
      sourceId: 'synthetic-sales-call',
      chunkId: 'synthetic-sales-call:0',
      locator: { timestamp: { startMs: 12_000, endMs: 27_000 } },
    },
  });
  const diagnostics = vi.mocked(console.error).mock.calls;
  expect(diagnostics).toHaveLength(1);
  expect(JSON.parse(String(diagnostics[0][0]))).toEqual({
    chunkId: 'synthetic-sales-call:0',
    review: 'dropped_notes',
    droppedNotes: [{ index: 1, reason: 'quote_not_found' }],
  });
});

test.each(['CI', 'GITHUB_ACTIONS'])(
  'guards %s before any file or provider calls',
  async (flag) => {
    await expect(runDistillationSmoke({ [flag]: 'true' })).resolves.toBe(1);
    expect(readFile).not.toHaveBeenCalled();
    expect(createLlmProvider).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('disabled in CI'),
    );
  },
);

test('prints the Ollama warm-up hint once and returns an error on exhaustion', async () => {
  vi.mocked(createLlmProvider).mockImplementation((_env, options) => ({
    async generate() {
      for (const attempt of [1, 2]) {
        await options?.onAttempt?.({
          provider: 'ollama',
          model: 'fixture-model',
          status: 'timeout',
          attempt,
          elapsedMs: 60_000,
        });
      }
      throw new LlmProviderError(
        'providers_exhausted',
        'Configured providers timed out.',
      );
    },
  }));
  await expect(runDistillationSmoke({})).resolves.toBe(1);
  expect(vi.mocked(console.error).mock.calls).toEqual([
    [expect.stringMatching(/ollama.*60 s.*warm the configured model/i)],
    [expect.stringContaining('providers_exhausted')],
  ]);
  expect(console.log).not.toHaveBeenCalled();
});
