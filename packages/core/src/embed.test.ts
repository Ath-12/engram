import { realpath } from 'node:fs/promises';
import { afterEach, expect, test, vi } from 'vitest';
import {
  createLocalEmbedder,
  EmbeddingError,
  embeddingModel,
  loadLocalEmbedder,
} from './embed.node.ts';
import {
  embedDistilledNote,
  EmbeddingLengthError,
  type DistilledNote,
} from './index.ts';

const runtime = vi.hoisted(() => {
  const model = vi.fn(async () => ({ last_hidden_state: 'hidden states' }));
  const tokenize = vi.fn((text: string) => ({
    input_ids: { size: text.split(' ').length + 2 },
    attention_mask: 'attention mask',
  }));
  return {
    model,
    tokenize,
    tokenizerLoader: vi.fn(async () => tokenize),
    modelLoader: vi.fn(async () => model),
    meanPooling: vi.fn(() => ({
      data: Float32Array.from({ length: 384 }, () => 2),
    })),
    env: {},
  };
});

vi.mock('@huggingface/transformers', () => ({
  AutoTokenizer: { from_pretrained: runtime.tokenizerLoader },
  AutoModel: { from_pretrained: runtime.modelLoader },
  env: runtime.env,
  mean_pooling: runtime.meanPooling,
}));

const qualifier = 'For first-time outreach only.';
const note: DistilledNote = {
  text: `Use a specific subject line. ${qualifier}`,
  supportingQuote: 'Use a specific subject line for first-time outreach only.',
  promptVersion: 'distillation-v1',
  citation: {
    sourceId: 'source-fixture',
    sourceLabel: 'Fixture',
    chunkId: 'chunk-fixture',
    ordinal: 1,
    locator: { startByte: 0, endByte: 57 },
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

test.each(['manual note', 'query'])(
  'rejects 257 word pieces in a %s before inference',
  async () => {
    vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
    vi.stubEnv('HF_HOME', undefined);
    const embed = createLocalEmbedder();
    const text = `${'the '.repeat(254)}only`;
    await expect(embed(text)).rejects.toMatchObject({
      name: 'EmbeddingLengthError',
      wordPieces: 257,
      limit: 256,
      message: expect.stringContaining('Shorten the text'),
    });
    expect(runtime.tokenize).toHaveBeenCalledExactlyOnceWith(text, {
      add_special_tokens: true,
      padding: false,
      truncation: false,
    });
    expect(runtime.modelLoader).not.toHaveBeenCalled();
    expect(runtime.model).not.toHaveBeenCalled();
  },
);

test('embeds 256 word pieces twice using the pinned CPU model and one cache', async () => {
  vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
  vi.stubEnv('HF_HOME', undefined);
  const cacheDir = await realpath(import.meta.dirname);
  const embed = createLocalEmbedder();
  const text = 'the '.repeat(254).trimEnd();
  const vectors = await Promise.all([embed(text), embed(text)]);
  const options = { cache_dir: cacheDir, revision: embeddingModel.revision };
  expect(runtime.tokenizerLoader).toHaveBeenCalledExactlyOnceWith(
    embeddingModel.id,
    options,
  );
  expect(runtime.modelLoader).toHaveBeenCalledExactlyOnceWith(
    embeddingModel.id,
    {
      ...options,
      device: 'cpu',
      dtype: 'q8',
    },
  );
  expect(process.env.HF_HOME).toBe(cacheDir);
  expect(runtime.env).toMatchObject({
    cacheDir,
    allowLocalModels: false,
    useFSCache: true,
  });
  expect(runtime.model).toHaveBeenCalledTimes(2);
  expect(runtime.meanPooling).toHaveBeenCalledWith(
    'hidden states',
    'attention mask',
  );
  expect(vectors[0]).toHaveLength(384);
  expect(Math.hypot(...vectors[0])).toBeCloseTo(1, 10);
  expect(vectors[0]).toEqual(vectors[1]);
});

test.each([
  undefined,
  '',
  '   ',
  'relative/cache',
  ...(process.platform === 'win32'
    ? ['C:model-cache', '\\model-cache', 'E:model-cache']
    : []),
])(
  'rejects an invalid MODEL_CACHE_DIR value (%s) before loading anything',
  async (path) => {
    vi.stubEnv('MODEL_CACHE_DIR', path);
    await expect(
      createLocalEmbedder()('Only for first-time outreach.'),
    ).rejects.toThrow('MODEL_CACHE_DIR');
    expect(runtime.tokenizerLoader).not.toHaveBeenCalled();
  },
);

test.each([
  ['tokenizer', runtime.tokenizerLoader],
  ['model', runtime.modelLoader],
])('reports a %s that cannot load, then tries again', async (_name, load) => {
  vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
  vi.stubEnv('HF_HOME', undefined);
  load.mockRejectedValueOnce(new Error('synthetic-secret'));
  const embed = createLocalEmbedder();
  const error = await embed('Synthetic.').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(EmbeddingError);
  expect(error).toMatchObject({
    message: 'The local embedding model could not load.',
  });
  await expect(embed('Synthetic.')).resolves.toHaveLength(384);
});

test('reports a model that loads but cannot embed', async () => {
  vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
  vi.stubEnv('HF_HOME', undefined);
  runtime.model.mockRejectedValueOnce(new Error('synthetic-secret'));
  await expect(createLocalEmbedder()('Synthetic.')).rejects.toEqual(
    new EmbeddingError('The local embedding model could not embed a text.'),
  );
});

test('checks the setting and runs the model before returning an embedder', async () => {
  await expect(loadLocalEmbedder(undefined)).rejects.toThrow(EmbeddingError);
  await expect(loadLocalEmbedder(' ')).rejects.toThrow(
    'MODEL_CACHE_DIR must be set to an absolute directory path.',
  );
  expect(runtime.tokenizerLoader).not.toHaveBeenCalled();
  vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
  vi.stubEnv('HF_HOME', undefined);
  await loadLocalEmbedder(import.meta.dirname);
  expect(runtime.model).toHaveBeenCalledOnce();
});

test('hides raw library warnings while checking the model', async () => {
  vi.stubEnv('MODEL_CACHE_DIR', import.meta.dirname);
  vi.stubEnv('HF_HOME', undefined);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const active = console.warn;
    runtime.tokenizerLoader.mockImplementationOnce(async () => {
      console.warn('synthetic-secret');
      throw new Error('synthetic-secret');
    });
    await expect(loadLocalEmbedder(import.meta.dirname)).rejects.toThrow(
      'The local embedding model could not load.',
    );
    expect(warn).not.toHaveBeenCalled();
    expect(console.warn).toBe(active);
  } finally {
    warn.mockRestore();
  }
});

test('embeds a fitting note without a rewrite', async () => {
  const embed = vi.fn(async () => [1]);
  const redistil = vi.fn();
  await expect(embedDistilledNote(note, embed, redistil)).resolves.toEqual({
    status: 'complete',
    note,
    vector: [1],
  });
  expect(redistil).not.toHaveBeenCalled();
});

test('rewrites an oversized note once and embeds the qualified replacement', async () => {
  const oversized = {
    ...note,
    text: `${'Use a specific subject line. '.repeat(60)}${qualifier}`,
  };
  const embed = vi
    .fn(async () => [1])
    .mockRejectedValueOnce(new EmbeddingLengthError(257));
  const redistil = vi.fn(async () => ({
    ...note,
    promptVersion: 'distillation-length-rewrite-v1',
  }));
  const result = await embedDistilledNote(oversized, embed, redistil);
  expect(redistil).toHaveBeenCalledExactlyOnceWith(oversized, 256);
  expect(embed.mock.calls).toEqual([[oversized.text], [note.text]]);
  expect(result).toMatchObject({
    status: 'complete',
    note: {
      text: expect.stringContaining(qualifier),
      citation: note.citation,
      supportingQuote: note.supportingQuote,
    },
    vector: [1],
  });
});

test('flags a chunk if the rewrite still exceeds the limit', async () => {
  const embed = vi.fn().mockRejectedValue(new EmbeddingLengthError(257));
  const redistil = vi.fn(async () => note);
  await expect(embedDistilledNote(note, embed, redistil)).resolves.toEqual({
    status: 'needs_review',
    chunkId: 'chunk-fixture',
    reason: 'embedding_too_long',
    wordPieces: 257,
    limit: 256,
  });
  expect(redistil).toHaveBeenCalledTimes(1);
  expect(embed).toHaveBeenCalledTimes(2);
});

test.each([null, { ...note, supportingQuote: 'Different evidence.' }])(
  'flags an invalid rewrite before embedding it',
  async (rewrite) => {
    const embed = vi.fn().mockRejectedValue(new EmbeddingLengthError(257));
    const redistil = vi.fn(async () => rewrite);
    await expect(embedDistilledNote(note, embed, redistil)).resolves.toEqual({
      status: 'needs_review',
      chunkId: 'chunk-fixture',
      reason: 'invalid_rewrite',
    });
    expect(embed).toHaveBeenCalledTimes(1);
  },
);

test('propagates an operational failure without re-distilling the note', async () => {
  const error = new Error('model unavailable');
  const embed = vi.fn().mockRejectedValue(error);
  const redistil = vi.fn();
  await expect(embedDistilledNote(note, embed, redistil)).rejects.toBe(error);
  expect(redistil).not.toHaveBeenCalled();
});
