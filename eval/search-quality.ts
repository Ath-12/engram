import { performance } from 'node:perf_hooks';
import { createLocalEmbedder } from '../packages/core/src/embed.node.ts';
import {
  meaningfulTerms,
  rerankCandidates,
} from '../packages/core/src/search.ts';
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

type Row = (typeof notes)[number] & { similarity: number };
type Policy = (query: string, rows: Row[]) => Row[];
const current: Policy = (query, rows) => rerankCandidates(query, rows, 5);
function terms(text: string) {
  const filler = new Set(
    'do does did can could should would when where which who why my we you our'.split(
      ' ',
    ),
  );
  return new Set(
    [...meaningfulTerms(text)]
      .filter((w) => !filler.has(w))
      .map((w) => w.replace(/(?<=.{3})(?:ing|ed|s)$/u, '')),
  );
}
function lexical(fusion: boolean): Policy {
  return (query, rows) => {
    const words = terms(query);
    const scored = rows.map((n, i) => {
      const note = terms(n.text);
      const coverage =
        [...words].filter((w) => note.has(w)).length / Math.max(1, words.size);
      return { ...n, coverage, i };
    });
    const ordered = scored.slice().sort((a, b) => b.coverage - a.coverage);
    const score = (n: (typeof scored)[number]) =>
      fusion
        ? 1 / (61 + n.i) + (n.coverage ? 1 / (61 + ordered.indexOf(n)) : 0)
        : 0.65 * n.similarity + 0.35 * n.coverage;
    return scored.sort((a, b) => score(b) - score(a)).slice(0, 5);
  };
}
const policies: Record<string, Policy> = { current };
if (split === 'tune') {
  for (const cutoff of [0.4, 0.5, 0.6, 0.7]) {
    policies['cosine ' + cutoff] = (q, r) =>
      current(
        q,
        r.filter((n) => n.similarity > cutoff),
      );
  }
  for (const margin of [0.01, 0.03, 0.05]) {
    policies['margin ' + margin] = (q, r) => {
      const ranked = rerankCandidates(q, r, 5);
      if (
        ranked.length >= 2 &&
        ranked[0].rerank_score - ranked[1].rerank_score < margin
      )
        return [];
      return ranked;
    };
  }
  policies.lexical = lexical(false);
  policies.fusion = lexical(true);
  policies.diverse = (q, r) => {
    const kept: Row[] = [];
    for (const n of rerankCandidates(q, r, r.length)) {
      const words = terms(n.text);
      if (
        kept.every((prev) => {
          const other = terms(prev.text);
          const common = [...words].filter((w) => other.has(w)).length;
          return common / (words.size + other.size - common) < 0.7;
        })
      )
        kept.push(n);
      if (kept.length === 5) break;
    }
    return kept;
  };
}

const samples = [];
for (const { query, source } of questions.filter((q) => q.split === split)) {
  const start = performance.now();
  const vector = await embed(query);
  const candidates = notes
    .map((n, i) => ({
      ...n,
      similarity: vectors[i].reduce((sum, x, j) => sum + x * vector[j], 0),
    }))
    .filter((n) => n.similarity > 0.3)
    .sort((a, b) => b.similarity - a.similarity);
  samples.push({ query, source, candidates, ms: performance.now() - start });
}
for (const [name, rank] of Object.entries(policies)) {
  let hit = 0,
    empty = 0,
    rejected = 0,
    ms = 0,
    repeatedSlots = 0;
  for (const { query, source, candidates, ms: base } of samples) {
    const start = performance.now();
    const top = rank(query, candidates);
    ms += base + performance.now() - start;
    repeatedSlots += top.length - new Set(top.map((n) => n.source)).size;
    if (source === null) empty += Number(!top.length);
    else {
      hit += Number(top.some((n) => n.source === source));
      rejected += Number(!top.length);
    }
  }
  console.log({
    name,
    split,
    hit,
    empty,
    rejected,
    repeatedSlots,
    meanMs: ms / samples.length,
  });
}
