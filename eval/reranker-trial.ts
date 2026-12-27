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
const { score } = await import('../packages/core/test/reranker-trial.ts');
const scored: {
  expected: string | null;
  results: { source: string; logit: number }[];
  ms: number;
}[] = [];
for (const { query, expected, ranked } of samples) {
  const start = performance.now();
  const scores = await score(
    query,
    ranked.map((n) => n.text),
  );
  if (scores.length !== ranked.length || !scores.every(Number.isFinite))
    throw Error('invalid logits');
  const results = ranked
    .map((n, index) => ({ ...n, logit: scores[index] }))
    .sort((a, b) => b.logit - a.logit);
  scored.push({ expected, results, ms: performance.now() - start });
}
function evaluate(cut: number) {
  return {
    ...report(
      scored.map(({ expected, results }) => ({
        expected,
        results: results.filter((n) => n.logit >= cut),
      })),
    ),
    cut,
  };
}
console.log(
  'mean added ms',
  scored.reduce((sum, r) => sum + r.ms, 0) / scored.length,
);
if (split === 'tune') {
  const options = [
    -Infinity,
    ...new Set(scored.map((r) => r.results[0]?.logit).filter(Number.isFinite)),
  ].map(evaluate);
  const winner = options
    .filter((o) => o.hits >= 22 && o.wronglyEmpty <= 1)
    .sort(
      (a, b) =>
        b.correctlyEmpty - a.correctlyEmpty ||
        b.hits - a.hits ||
        a.wronglyEmpty - b.wronglyEmpty ||
        a.cut - b.cut,
    )[0];
  console.log('no cutoff', evaluate(-Infinity), 'winner', winner);
  if (!winner)
    console.log(
      'diagnostic cutoff',
      options
        .filter((o) => o.wronglyEmpty <= 1)
        .sort(
          (a, b) =>
            b.hits - a.hits ||
            b.correctlyEmpty - a.correctlyEmpty ||
            a.cut - b.cut,
        )[0],
    );
} else console.log('frozen holdout', evaluate(-10.439809799194336));
