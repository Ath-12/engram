import { performance } from 'node:perf_hooks';
import { createLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { rerankCandidates } from '../packages/core/src/search.ts';
import { notes, questions } from './search-fixture.ts';

const split = process.argv[2];
if (split !== 'tune' && split !== 'holdout')
  throw new Error('Choose tune or holdout');
globalThis.fetch = async () => {
  throw new Error('Offline benchmark. Populate MODEL_CACHE_DIR first.');
};
const embed = createLocalEmbedder();
const vectors: number[][] = [];
for (const n of notes) vectors.push(await embed(n.text));
let hit = 0,
  empty = 0,
  rejected = 0,
  ms = 0;
for (const { query, source } of questions.filter((q) => q.split === split)) {
  const start = performance.now();
  const vector = await embed(query);
  const candidates = notes
    .map((n, i) => ({
      ...n,
      similarity: vectors[i].reduce((sum, x, j) => sum + x * vector[j], 0),
    }))
    .filter((n) => n.similarity > 0.3);
  const top = rerankCandidates(query, candidates, 5);
  ms += performance.now() - start;
  if (source === null) empty += Number(!top.length);
  else {
    hit += Number(top.some((n) => n.source === source));
    rejected += Number(!top.length);
  }
}
console.log({
  split,
  hit,
  empty,
  rejected,
  meanMs: ms / questions.filter((q) => q.split === split).length,
});
