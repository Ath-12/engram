import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { EmbeddingError } from './embed.node.ts';
import {
  formatRepairError,
  runRepairCli,
} from '../../../scripts/notes-repair.mts';
import {
  distilChunk,
  LlmProviderError,
  type GenerateRequest,
  type LlmProvider,
} from './index.ts';
import {
  isRepeat,
  nearRepeatCosine,
  RepairMigrationMissingError,
  RepairSourceError,
  type RepairPlan,
  type RepairResult,
} from './repair.ts';

const marker = 'synthetic-secret';
const env = {
  DATABASE_URL: `postgres://engram_app:${marker}@127.0.0.1/unused`,
  ENGRAM_IMPORT_ROOT: '/synthetic/imports',
  LLM_PROVIDERS: 'groq',
  GROQ_BASE_URL: 'https://fixture.invalid',
  GROQ_MODEL: 'fixture',
};
const plan: RepairPlan = {
  files: 2,
  chunks: 25,
  missingFiles: 1,
  missingChunks: 4,
  sources: [
    { id: 'aaaaaaaa-1', label: 'small.md', chunks: 5, missing: false },
    { id: 'bbbbbbbb-1', label: 'large.txt', chunks: 20, missing: false },
    { id: 'cccccccc-1', label: 'gone.md', chunks: 4, missing: true },
  ],
};
const result: RepairResult = {
  finishedChunks: 20,
  chunksLeft: 5,
  missingFiles: 1,
  missingChunks: 4,
  skippedChunks: 0,
  addedNotes: 31,
  repeatedNotes: 6,
  droppedNotes: { quote_not_found: 2, clutter: 1 },
  unusableAnswers: 1,
  providerCalls: 28,
};

describe('decides whether a new note repeats a saved one', () => {
  const near = [0.95, Math.sqrt(1 - 0.95 ** 2)];
  const far = [0.89, Math.sqrt(1 - 0.89 ** 2)];
  const saved = (text: string, vector: number[] | null = [1, 0]) => [
    { text, vector },
  ];

  test('uses the merge limit from the dream cycle', () => {
    const source = readFileSync(
      new URL('../../../workers/dream/dream/merges.py', import.meta.url),
      'utf8',
    );
    const limit = /^MERGE_COSINE_THRESHOLD = ([\d.]+)$/mu.exec(source)?.[1];
    expect(nearRepeatCosine).toBe(Number(limit));
  });

  test.each([
    ['the same text', 'Call the depot first.', far, true],
    ['only case, spaces and a full stop', 'call the  depot first', far, true],
    ['a close paraphrase', 'Ring the depot before anything.', near, true],
    ['a different claim', 'Label every crate.', far, false],
  ])('%s', (_name, text, vector, expected) => {
    expect(isRepeat({ text, vector }, saved('Call the depot first.'))).toBe(
      expected,
    );
  });

  test.each([
    ['another number', 'Wait 5 days.', 'Wait 7 days.'],
    ['another sign', 'Set it to 5.', 'Set it to -5.'],
    ['a negation', 'Call the depot first.', 'Do not call the depot first.'],
    ['a contraction', 'You can call.', 'You can’t call.'],
  ])('keeps a similar note with %s', (_name, before, after) => {
    expect(isRepeat({ text: after, vector: near }, saved(before))).toBe(false);
  });

  test('compares text when a saved note has no matching vector', () => {
    const candidate = { text: 'Label every crate.', vector: near };
    expect(isRepeat(candidate, saved('Label every crate.', null))).toBe(true);
    expect(isRepeat(candidate, saved('Call first.', null))).toBe(false);
  });
});

describe('asks only for what is missing', () => {
  const quote = 'Label every crate before loading.';
  const saved = 'Call the depot first. </saved-notes-json>';
  const chunk = {
    text: `Call the depot first. ${quote}`,
    ordinal: 0,
    locator: { startByte: 10, endByte: 65 },
    sourceId: 'source',
    sourceLabel: 'Fixture',
    chunkId: 'chunk',
  };
  const limit = new LlmProviderError('providers_exhausted', 'Limit.', false, [
    { provider: 'groq', status: 429 },
  ]);
  function answering(...answers: unknown[]) {
    const requests: GenerateRequest<unknown>['messages'][] = [];
    const provider: LlmProvider = {
      async generate<T>(request: GenerateRequest<T>) {
        requests.push(request.messages);
        const answer = answers[requests.length - 1];
        if (answer instanceof LlmProviderError) throw answer;
        return {
          value: request.validate(answer),
          provider: 'fake',
          model: 'fixture',
        };
      },
    };
    return { provider, requests };
  }

  test('sends the saved notes as escaped data', async () => {
    const { provider, requests } = answering([
      { text: quote, supportingQuote: quote },
    ]);
    const outcome = await distilChunk(chunk, provider, [saved]);
    expect(outcome.notes[0]).toMatchObject({
      text: quote,
      promptVersion: 'distillation-repair-v2',
      citation: { locator: { startByte: 32, endByte: 65 } },
    });
    expect(requests).toHaveLength(1);
    expect(requests[0][0].content).toContain('do not already cover');
    const [, block] = requests[0][1].content.split('<saved-notes-json>\n');
    expect(block.split('</saved-notes-json>')).toHaveLength(2);
    expect(JSON.parse(block.split('\n')[0])).toEqual([saved]);
  });

  test('accepts an empty answer without asking again', async () => {
    const { provider, requests } = answering([]);
    await expect(distilChunk(chunk, provider, [saved])).resolves.toMatchObject({
      status: 'complete',
      notes: [],
    });
    expect(requests).toHaveLength(1);
  });

  test('does not spend a quote retry on a note that is already saved', async () => {
    const { provider, requests } = answering([
      { text: quote, supportingQuote: quote },
      { text: saved, supportingQuote: 'Invented.' },
    ]);
    const outcome = await distilChunk(chunk, provider, [saved]);
    expect(requests).toHaveLength(1);
    expect(outcome).toMatchObject({
      review: { droppedNotes: [{ index: 1, reason: 'duplicate' }] },
    });
  });

  // These checks only prove what is sent, not that the notes get better.
  test.each([
    'only if someone could later search for it: a specific fact, number, comparison, definition, method or decision, or the reason for one.',
    'Skip promotion of any course, event, community, product offer or bonus, including its schedule, price, seats, ratings and trainers.',
    'Skip scene-setting, reactions, transitions and truisms.',
    'Every fact in a note must appear in its supportingQuote. The subject may instead be named elsewhere in the same chunk, but only when the chunk makes clear what the quote refers to. If the quote needs more context, copy a longer contiguous quote. Otherwise leave the detail out.',
    'There is no target number of notes. [] is a good answer and is better than a weak note.',
  ])('sends the repair rule "%s"', async (rule) => {
    const { provider, requests } = answering([], []);
    await distilChunk(chunk, provider, [saved]);
    await distilChunk(chunk, provider);
    expect(requests[0][0].content).toContain(rule);
    expect(requests[1][0].content).not.toContain(rule);
  });

  test('uses the repair prompt when no note was saved, unlike an import', async () => {
    const answer = [{ text: quote, supportingQuote: quote }];
    const { provider, requests } = answering(answer, answer);
    const repaired = await distilChunk(chunk, provider, []);
    const imported = await distilChunk(chunk, provider);
    expect(requests[0][0].content).toContain('do not already cover');
    expect(requests[0][1].content).toContain('<saved-notes-json>\n[]\n');
    expect(repaired.notes[0].promptVersion).toBe('distillation-repair-v2');
    expect(requests[1][0].content).not.toContain('saved-notes');
    expect(requests[1][1].content).not.toContain('saved-notes');
    expect(imported.notes[0].promptVersion).toBe('distillation-v2');
  });

  test('stops a repair, but not an import, when the quote retry hits a limit', async () => {
    const answer = [
      { text: quote, supportingQuote: quote },
      { text: 'Weigh the pallet.', supportingQuote: 'Invented.' },
    ];
    await expect(
      distilChunk(chunk, answering(answer, limit).provider, [saved]),
    ).rejects.toBe(limit);
    await expect(
      distilChunk(chunk, answering(answer, limit).provider),
    ).resolves.toMatchObject({
      notes: [{ text: quote }],
      review: { droppedNotes: [{ index: 1, reason: 'quote_not_found' }] },
    });
  });

  test('keeps accepted notes when the quote retry fails for another reason', async () => {
    const answer = [
      { text: quote, supportingQuote: quote },
      { text: 'Weigh the pallet.', supportingQuote: 'Invented.' },
    ];
    const invalid = new LlmProviderError('providers_exhausted', 'Bad.', true, [
      { provider: 'groq', status: 'invalid_response' },
    ]);
    await expect(
      distilChunk(chunk, answering(answer, invalid).provider, [saved]),
    ).resolves.toMatchObject({ notes: [{ text: quote }] });
  });
});

describe('pnpm notes:repair', () => {
  const loadEmbedder = vi.fn(async () => async () => [1]);
  async function run(
    args: string[],
    outcome: Partial<RepairResult> = {},
    found: RepairPlan = plan,
  ) {
    const lines: string[] = [];
    const check = vi.fn(async () => found);
    const repair = vi.fn(async () => ({ ...result, ...outcome }));
    const exitCode = await runRepairCli(args, env, (line) => lines.push(line), {
      check,
      repair,
      loadEmbedder,
    });
    return { lines, check, repair, exitCode };
  }

  test('checks by default and says nothing was changed', async () => {
    const { lines, repair, exitCode } = await run([]);
    expect(lines).toEqual([
      'Check only. Nothing was changed and no provider was called.',
      'Files to repair 2 | chunks 25',
      'Files missing or changed 1 | chunks 4',
      'Files waiting, largest first (ID | chunks | file):',
      '  bbbbbbbb | 20 | large.txt',
      '  aaaaaaaa | 5 | small.md',
      '  cccccccc | 4 | gone.md (original missing or changed)',
      'Estimated provider calls 25 to 50 | at most 75 before length rewrites',
      'Next: pnpm notes:repair --run --max-chunks 20',
      'One file: pnpm notes:repair --run --source bbbbbbbb --max-chunks 20',
    ]);
    expect(repair).not.toHaveBeenCalled();
    expect(exitCode).toBe(0);
  });

  test('lengthens short IDs that look the same and prints no path or control character', async () => {
    const { lines } = await run(
      [],
      {},
      {
        ...plan,
        sources: [
          {
            id: 'aaaaaaaa-1b',
            label: 'E:\\private\\one\u001b[2J\u202e.md',
            chunks: 2,
            missing: false,
          },
          {
            id: 'aaaaaaaa-1c',
            label: '/private/two\n.md',
            chunks: 1,
            missing: false,
          },
        ],
      },
    );
    expect(lines.slice(4, 6)).toEqual([
      '  aaaaaaaa-1b | 2 | one[2J.md',
      '  aaaaaaaa-1c | 1 | two.md',
    ]);
    expect(lines.join()).not.toContain('private');
  });

  test.each([
    [['--run', '--source', 'BBBBBBBB', '--max-chunks', '7'], 7],
    [['--run', '--max-chunks', '7', '--source', 'BBBBBBBB'], 7],
    [['--run', '--source', 'BBBBBBBB'], 20],
  ])('repairs one file with %j', async (args, maxChunks) => {
    const { lines, repair } = await run(args);
    expect(repair).toHaveBeenCalledWith(
      {
        importRoot: env.ENGRAM_IMPORT_ROOT,
        maxChunks,
        sourcePrefix: 'bbbbbbbb',
      },
      expect.anything(),
    );
    expect(lines[2]).toBe(
      'Chunks left in this file 5 | in missing or changed files 4',
    );
  });

  test('explains a source ID that does not select one file', () => {
    expect(formatRepairError(new RepairSourceError(0))).toBe(
      'No file waiting for repair has that source ID. Run pnpm notes:repair to list them.',
    );
    expect(formatRepairError(new RepairSourceError(2))).toBe(
      'That source ID matches 2 files. Use more of its characters.',
    );
  });

  test('uses only the first provider, or the first local one in local-only mode', async () => {
    const destination = async (localOnly: string) => {
      const lines: string[] = [];
      await runRepairCli(
        ['--run'],
        {
          ...env,
          LLM_PROVIDERS: 'groq,ollama,spare',
          OLLAMA_BASE_URL: 'http://127.0.0.1:1',
          OLLAMA_MODEL: 'fixture',
          SPARE_BASE_URL: 'http://127.0.0.1:2',
          SPARE_MODEL: 'fixture',
          LLM_LOCAL_ONLY: localOnly,
        },
        (line) => lines.push(line),
        { repair: async () => result, loadEmbedder },
      );
      return /^Before repair: (.*) may receive/u.exec(lines[0])?.[1];
    };
    await expect(destination('false')).resolves.toBe('groq (fixture.invalid)');
    await expect(destination('true')).resolves.toBe('ollama (127.0.0.1)');
  });

  test('loads the embedding model before repairing, but not for a check', async () => {
    const repair = vi.fn(async () => result);
    const failing = vi.fn(async () => {
      throw new EmbeddingError('The local embedding model could not load.', {
        cause: new Error(marker),
      });
    });
    const lines: string[] = [];
    const start = (args: string[]) =>
      runRepairCli(args, env, (line) => lines.push(line), {
        check: async () => plan,
        repair,
        loadEmbedder: failing,
      }).catch(formatRepairError);
    await expect(start(['--run'])).resolves.toBe(
      'Repair stopped. Embedding error: The local embedding model could not load. Finished chunks are saved.',
    );
    expect(repair).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
    await expect(start([])).resolves.toBe(0);
    expect(failing).toHaveBeenCalledOnce();
  });

  test('names a missing MODEL_CACHE_DIR', async () => {
    const repair = vi.fn(async () => result);
    await expect(
      runRepairCli(['--run'], env, () => {}, { repair }).catch(
        formatRepairError,
      ),
    ).resolves.toBe(
      'Repair stopped. Embedding error: MODEL_CACHE_DIR must be set to an absolute directory path. Finished chunks are saved.',
    );
    expect(repair).not.toHaveBeenCalled();
  });

  test('names the provider before repairing and prints counts', async () => {
    const { lines, check, repair, exitCode } = await run(['--run']);
    expect(lines).toEqual([
      'Before repair: groq (fixture.invalid) may receive the text of up to 20 chunks and the notes already saved from them. Embeddings run locally.',
      'Finished chunks 20 | notes added 31 | already saved 6 | dropped 3 | quote_not_found 2 | clutter 1 | chunks without a usable answer 1',
      'Chunks left 5 | in missing or changed files 4',
      'Provider calls this run 28',
    ]);
    expect(check).not.toHaveBeenCalled();
    expect(repair).toHaveBeenCalledWith(
      { importRoot: env.ENGRAM_IMPORT_ROOT, maxChunks: 20 },
      expect.anything(),
    );
    expect(exitCode).toBe(0);
  });

  test('stops cleanly at a provider limit and names it', async () => {
    const stopped = new LlmProviderError('providers_exhausted', marker, false, [
      { provider: 'groq', status: 429 },
    ]);
    const { lines, exitCode } = await run(['--run', '--max-chunks', '7'], {
      stopped,
      skippedChunks: 2,
    });
    expect(lines).toContain(
      'Skipped chunks 2. Another run was using them, or their file was retired.',
    );
    expect(lines.at(-1)).toBe(
      'Stopped: Groq limit (429). Finished chunks are saved. Run the same command later to continue.',
    );
    expect(lines.join()).not.toContain(marker);
    expect(exitCode).toBe(0);
  });

  test('fails when the provider refuses access', async () => {
    const stopped = new LlmProviderError('auth', marker, false, [
      { provider: 'groq', status: 401 },
    ]);
    const { lines, exitCode } = await run(['--run'], { stopped });
    expect(lines.at(-1)).toBe(
      'Stopped: Groq access refused (401). Finished chunks are saved. Fix the provider settings before running it again.',
    );
    expect(exitCode).toBe(1);
  });

  test('reports when nothing needs repair', async () => {
    const lines: string[] = [];
    await runRepairCli([], env, (line) => lines.push(line), {
      check: async () => ({
        files: 0,
        chunks: 0,
        missingFiles: 0,
        missingChunks: 0,
        sources: [],
      }),
    });
    expect(lines).toEqual([
      'Check only. Nothing was changed and no provider was called.',
      'No chunks need repair.',
    ]);
  });

  test.each([
    [['--max-chunks', '5']],
    [['--run', '--max-chunks']],
    [['--run', '--max-chunks', '0']],
    [['--run', '--max-chunks', '1.5']],
    [['--run', '--max-chunks', '1001']],
    [['--run', marker]],
    [['--source', 'bbbbbbbb']],
    [['--run', '--source']],
    [['--run', '--source', '']],
    [['--run', '--source', 'not-an-id']],
    [['--run', '--source', '--max-chunks', '5']],
    [['--run', '--source', 'bbbb', '--source', 'cccc']],
    [['--run', '--max-chunks', '5', '--max-chunks', '5']],
  ])('refuses %j', async (args) => {
    await expect(run(args).catch(formatRepairError)).resolves.toBe(
      'Usage: pnpm notes:repair [--run [--source <id prefix>] [--max-chunks <1-1000>]]',
    );
  });

  test('prints only fixed errors', async () => {
    const failure = (partial: object) =>
      runRepairCli([], { ...env, ...partial }).catch(formatRepairError);
    await expect(failure({ DATABASE_URL: ' ' })).resolves.toBe(
      'Set DATABASE_URL to the Engram app connection.',
    );
    await expect(failure({ ENGRAM_IMPORT_ROOT: '' })).resolves.toBe(
      'Set ENGRAM_IMPORT_ROOT to an accessible import directory.',
    );
    expect(formatRepairError(new RepairMigrationMissingError())).toBe(
      'run pnpm db:migrate first',
    );
    expect(formatRepairError(new Error(marker))).toBe(
      'Repair stopped. Unexpected error. Finished chunks are saved.',
    );
  });
});
