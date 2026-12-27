import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env,
} from '@huggingface/transformers';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const modelId = 'Xenova/ms-marco-MiniLM-L-6-v2';
const revision = 'a09144355adeed5f58c8ed011d209bf8ee5a1fec';
const dir = join(process.env.MODEL_CACHE_DIR!, modelId, revision);
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.useFSCache = false;
const start = performance.now();
const tokenizer = await AutoTokenizer.from_pretrained(dir, {
  local_files_only: true,
});
const model = await AutoModelForSequenceClassification.from_pretrained(dir, {
  local_files_only: true,
  device: 'cpu',
  dtype: 'q8',
  session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
});
console.log('Model load ms', performance.now() - start);
export async function score(query: string, docs: string[]) {
  if (!docs.length) return [];
  const batch = tokenizer(
    docs.map(() => query),
    { text_pair: docs, padding: true, truncation: true, max_length: 512 },
  );
  const { logits } = await model(batch);
  return Array.from(logits.data as Float32Array);
}
