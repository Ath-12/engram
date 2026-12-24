import { mkdir, realpath } from 'node:fs/promises';
import { dirname, posix, win32 } from 'node:path';
import {
  EmbeddingLengthError,
  maxEmbeddingWordPieces,
  type Embedder,
} from './embed.ts';

export const embeddingModel = {
  id: 'Xenova/all-MiniLM-L6-v2',
  revision: '751bff37182d3f1213fa05d7196b954e230abad9',
  pooling: 'mean',
  dimensions: 384,
} as const;

const onAllowedDrive = (path: string, platform = process.platform) =>
  platform !== 'win32' || /^E:[\\/]/i.test(path);

export function validateModelCachePath(
  value: string | undefined,
  platform = process.platform,
): string {
  const { isAbsolute, resolve } = platform === 'win32' ? win32 : posix;
  const directory = value?.trim();
  if (!directory || !isAbsolute(directory)) {
    throw new Error(
      'MODEL_CACHE_DIR must be set to an absolute directory path.',
    );
  }

  const requested = resolve(directory);
  // A drive-rooted Windows path can resolve against the current drive.
  if (
    !onAllowedDrive(directory, platform) ||
    !onAllowedDrive(requested, platform)
  ) {
    throw new Error(
      'MODEL_CACHE_DIR must be an absolute path on E: on Windows.',
    );
  }
  return requested;
}

async function resolveModelCacheDir(
  value = process.env.MODEL_CACHE_DIR,
): Promise<string> {
  const requested = validateModelCachePath(value);
  let resolved: string;
  try {
    resolved = await realpath(requested);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = dirname(requested);
    if (parent === requested) {
      throw new Error('The drive for MODEL_CACHE_DIR is unavailable.');
    }
    await resolveModelCacheDir(parent);
    await mkdir(requested, { recursive: true });
    resolved = await realpath(requested);
  }

  if (!onAllowedDrive(resolved)) {
    throw new Error(
      'MODEL_CACHE_DIR must resolve to a directory on E: on Windows.',
    );
  }
  return resolved;
}

async function loadTokenizer() {
  const cacheDir = await resolveModelCacheDir();
  process.env.HF_HOME = cacheDir;

  const { AutoTokenizer, AutoModel, env, mean_pooling } =
    await import('@huggingface/transformers');
  env.cacheDir = cacheDir;
  env.allowLocalModels = false;
  env.useBrowserCache = false;
  env.useCustomCache = false;
  env.useFSCache = true;

  const options = { cache_dir: cacheDir, revision: embeddingModel.revision };
  const tokenizer = await AutoTokenizer.from_pretrained(
    embeddingModel.id,
    options,
  );
  let model: ReturnType<typeof AutoModel.from_pretrained> | undefined;

  return {
    tokenizer,
    meanPooling: mean_pooling,
    loadModel() {
      model ??= AutoModel.from_pretrained(embeddingModel.id, {
        ...options,
        device: 'cpu',
        dtype: 'q8',
      }).catch((error: unknown) => {
        model = undefined;
        throw error;
      });
      return model;
    },
  };
}

async function embedText(
  text: string,
  {
    tokenizer,
    loadModel,
    meanPooling,
  }: Awaited<ReturnType<typeof loadTokenizer>>,
): Promise<number[]> {
  const input = tokenizer(text, {
    add_special_tokens: true,
    padding: false,
    truncation: false,
  });
  const wordPieces = input.input_ids.size;
  if (wordPieces > maxEmbeddingWordPieces) {
    throw new EmbeddingLengthError(wordPieces);
  }

  const model = await loadModel();
  const output = await model(input);
  const pooled = meanPooling(output.last_hidden_state, input.attention_mask);
  const vector = Array.from(pooled.data as Float32Array);
  const norm = Math.hypot(...vector);
  if (
    vector.length !== embeddingModel.dimensions ||
    !Number.isFinite(norm) ||
    norm === 0
  ) {
    throw new Error('Embedding model returned an invalid vector.');
  }
  return vector.map((value) => value / norm);
}

export function createLocalEmbedder(): Embedder {
  let runtime: ReturnType<typeof loadTokenizer> | undefined;
  return async (text) => {
    runtime ??= loadTokenizer().catch((error: unknown) => {
      runtime = undefined;
      throw error;
    });
    return embedText(text, await runtime);
  };
}
