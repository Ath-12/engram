import { performance } from 'node:perf_hooks';
import { createLocalEmbedder } from '../packages/core/src/embed.node.ts';
import { rerankCandidates } from '../packages/core/src/search.ts';
import { notes } from './search-fixture.ts';
import { domains } from './challenge.ts';

const split = process.argv[2];
if (split !== 'tune' && split !== 'holdout')
  throw Error('Choose tune or holdout');
globalThis.fetch = async () => {
  throw Error('Offline fixture only');
};
const embed = createLocalEmbedder();
const corpus = [
  ...notes,
  ...domains.flatMap(([name, ...facts], i) =>
    facts.slice(0, 3).map((fact, j) => ({
      id: 'challenge-' + i + '-' + j,
      source: 'challenge-' + i + '-' + j,
      text: name + '. ' + fact,
    })),
  ),
];
// Separate policy versions share terms but differ in scope.
for (const [i, [name, ...facts]] of domains.entries()) {
  for (const [j, fact] of facts.slice(0, 3).entries()) {
    for (const policy of [
      'Retired pilot',
      'Cancelled proposal',
      'Training example',
      'Superseded policy',
    ]) {
      const id = 'near-' + i + '-' + j + '-' + policy;
      corpus.push({
        id,
        source: id,
        text: name + ' — ' + policy + ' (obsolete). ' + fact,
      });
    }
  }
}
const vectors: number[][] = [];
for (const n of corpus) vectors.push(await embed(n.text));
const samples = [];
for (const [i, row] of domains.entries()) {
  if ((i < 10 ? 'tune' : 'holdout') !== split) continue;
  for (const [j, query] of row.slice(4).entries()) {
    const expected = j < 3 ? 'challenge-' + i + '-' + j : null;
    const start = performance.now();
    const v = await embed(query);
    const rows = corpus
      .map((n, k) => ({
        ...n,
        similarity: vectors[k].reduce((s, x, d) => s + x * v[d], 0),
      }))
      .filter((n) => n.similarity > 0.3);
    const ranked = rerankCandidates(query, rows, 30);
    samples.push({ query, expected, ranked, ms: performance.now() - start });
  }
}
function report(
  rows: { expected: string | null; results: { source: string }[] }[],
) {
  const positive = rows.filter((r) => r.expected);
  return {
    hits: positive.filter((r) =>
      r.results.slice(0, 5).some((n) => n.source === r.expected),
    ).length,
    wronglyEmpty: positive.filter((r) => !r.results.length).length,
    correctlyEmpty: rows.filter((r) => !r.expected && !r.results.length).length,
  };
}
console.log(
  split,
  corpus.length,
  report(samples.map((r) => ({ ...r, results: r.ranked }))),
  samples.reduce((s, r) => s + r.ms, 0) / samples.length,
);
