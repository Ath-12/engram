// The three embedding models of this test, pinned, and how each wants its input.
import { mkdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  embeddingModel,
  EmbeddingError,
  validateModelCachePath,
} from '../../packages/core/src/embed.node.ts';

export interface Model {
  id: string;
  revision: string;
  pooling: 'mean' | 'cls';
  // The exact text each model page asks for.
  queryPrefix: string;
  passagePrefix: string;
  maxPieces: number;
  // Exact sizes from the model page, in bytes.
  files: Record<string, number>;
}

export const models = {
  minilm: {
    id: embeddingModel.id,
    revision: embeddingModel.revision,
    pooling: 'mean',
    queryPrefix: '',
    passagePrefix: '',
    maxPieces: 256,
    files: {
      'onnx/model_quantized.onnx': 22_972_370,
      'tokenizer.json': 711_661,
      'tokenizer_config.json': 366,
      'config.json': 650,
    },
  },
  e5: {
    id: 'Xenova/multilingual-e5-small',
    revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
    pooling: 'mean',
    queryPrefix: 'query: ',
    passagePrefix: 'passage: ',
    maxPieces: 512,
    files: {
      'onnx/model_quantized.onnx': 118_308_185,
      'tokenizer.json': 17_082_730,
      'tokenizer_config.json': 443,
      'config.json': 658,
    },
  },
  bge: {
    id: 'Xenova/bge-small-en-v1.5',
    revision: 'ea104dacec62c0de699686887e3f920caeb4f3e3',
    // BAAI's page reads the first token. The example for the converted copy
    // averages all tokens. This test follows the maker.
    pooling: 'cls',
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
    passagePrefix: '',
    maxPieces: 512,
    files: {
      'onnx/model_quantized.onnx': 34_014_426,
      'tokenizer.json': 711_396,
      'tokenizer_config.json': 366,
      'config.json': 683,
    },
  },
} as const satisfies Record<string, Model>;
export type ModelName = keyof typeof models;

interface Tensor {
  data: Float32Array;
  dims: number[];
}
type Inputs = { input_ids: { size: number } };
interface Transformers {
  env: {
    cacheDir: string;
    allowLocalModels: boolean;
    useBrowserCache: boolean;
    useCustomCache: boolean;
    useFSCache: boolean;
  };
  AutoTokenizer: {
    from_pretrained(
      id: string,
      options: object,
    ): Promise<(text: string, options: object) => Inputs>;
  };
  AutoModel: {
    from_pretrained(
      id: string,
      options: object,
    ): Promise<(inputs: Inputs) => Promise<{ last_hidden_state: Tensor }>>;
  };
}

async function cacheDirectory() {
  const requested = validateModelCachePath(process.env.MODEL_CACHE_DIR);
  await mkdir(requested, { recursive: true });
  return validateModelCachePath(await realpath(requested));
}

/** How many bytes still have to be downloaded for this model. */
export async function missingBytes(name: ModelName) {
  const { id, revision, files } = models[name];
  const root = join(await cacheDirectory(), id, revision);
  let missing = 0;
  for (const [file, size] of Object.entries(files)) {
    const found = await stat(join(root, file)).catch(() => undefined);
    if (found?.size !== size) missing += size;
  }
  return missing;
}

export interface TestEmbedder {
  question(text: string): Promise<number[]>;
  // Embeds the first text that fits the model. The last one must fit.
  note(texts: readonly string[]): Promise<{ vector: number[]; used: number }>;
}

// The package belongs to packages/core, so it is loaded from there.
const library = new URL(
  '../../packages/core/node_modules/@huggingface/transformers/dist/transformers.node.mjs',
  import.meta.url,
).href;

export async function loadEmbedder(name: ModelName): Promise<TestEmbedder> {
  const model: Model = models[name];
  const cacheDir = await cacheDirectory();
  process.env.HF_HOME = cacheDir;
  const load = async () => {
    const { AutoModel, AutoTokenizer, env } = (await import(
      library
    )) as Transformers;
    Object.assign(env, {
      cacheDir,
      allowLocalModels: false,
      useBrowserCache: false,
      useCustomCache: false,
      useFSCache: true,
    });
    const options = { cache_dir: cacheDir, revision: model.revision };
    return {
      tokenize: await AutoTokenizer.from_pretrained(model.id, options),
      run: await AutoModel.from_pretrained(model.id, {
        ...options,
        device: 'cpu',
        dtype: 'q8',
      }),
    };
  };
  // Windows can keep a file locked for a moment after its download.
  const { tokenize, run } = await load()
    .catch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return load();
    })
    .catch((cause: unknown) => {
      throw new EmbeddingError('The local embedding model could not load.', {
        cause,
      });
    });

  const prepare = (text: string) =>
    tokenize(text, {
      add_special_tokens: true,
      padding: false,
      truncation: false,
    });
  const fits = (inputs: Inputs) => inputs.input_ids.size <= model.maxPieces;
  const embed = async (inputs: Inputs) => {
    const { data, dims } = (await run(inputs)).last_hidden_state;
    const [, pieces, size] = dims;
    const rows = model.pooling === 'cls' ? 1 : pieces;
    const sum = new Array<number>(size).fill(0);
    for (let row = 0; row < rows; row++)
      for (let i = 0; i < size; i++) sum[i] += data[row * size + i];
    const length = Math.hypot(...sum);
    if (size !== embeddingModel.dimensions || !(length > 0))
      throw new Error('The model returned an invalid vector.');
    return sum.map((value) => value / length);
  };
  return {
    async question(text) {
      const inputs = prepare(model.queryPrefix + text);
      if (!fits(inputs)) throw new Error('A question is too long.');
      return embed(inputs);
    },
    async note(texts) {
      for (const [used, text] of texts.entries()) {
        const inputs = prepare(model.passagePrefix + text);
        if (fits(inputs)) return { vector: await embed(inputs), used };
      }
      throw new Error('A note is too long.');
    },
  };
}
