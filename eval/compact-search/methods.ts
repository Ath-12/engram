// The frozen methods and rules. README.md defines them. Do not change them.
import { meaningfulTerms } from '../../packages/core/src/search.ts';

export const methods = ['S5', 'S10', 'D10', 'H10'] as const;
export type Method = (typeof methods)[number];
type Candidate = 'D10' | 'H10';

export interface Totals {
  // IDs of the answerable questions that were reached.
  files: string[];
  chunks: string[];
  meanTokens: number;
}

const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function spreadOverFiles<T>(
  ranked: readonly T[],
  fileOf: (item: T) => string,
  k: number,
) {
  const taken = new Map<string, number>();
  const first: T[] = [];
  const skipped: T[] = [];
  for (const item of ranked) {
    const file = fileOf(item);
    const count = taken.get(file) ?? 0;
    if (count === 2) skipped.push(item);
    else {
      taken.set(file, count + 1);
      first.push(item);
    }
  }
  return [...first, ...skipped].slice(0, k);
}

function words(text: string) {
  const kept = meaningfulTerms(text);
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => kept.has(word));
}

export function keywordRanking<T extends { id: string; text: string }>(
  query: string,
  items: readonly T[],
) {
  const k1 = 1.2;
  const b = 0.75;
  const documents = items.map((item) => ({ item, words: words(item.text) }));
  const meanLength =
    documents.reduce((sum, { words }) => sum + words.length, 0) /
    documents.length;
  const terms = [...meaningfulTerms(query)].map((term) => {
    const found = documents.filter(({ words }) => words.includes(term)).length;
    return {
      term,
      idf: Math.log(1 + (documents.length - found + 0.5) / (found + 0.5)),
    };
  });
  return documents
    .map(({ item, words }) => ({
      ...item,
      score: terms.reduce((sum, { term, idf }) => {
        const count = words.filter((word) => word === term).length;
        const length = k1 * (1 - b + (b * words.length) / meanLength);
        return sum + (idf * count * (k1 + 1)) / (count + length);
      }, 0),
    }))
    .filter(({ score }) => score > 0)
    .sort((x, y) => y.score - x.score || byId(x, y));
}

export function joinRankings<T extends { id: string }>(
  ...rankings: readonly T[][]
) {
  const joined = new Map<string, { item: T; score: number }>();
  for (const ranking of rankings)
    for (const [index, item] of ranking.entries()) {
      const entry = joined.get(item.id) ?? { item, score: 0 };
      entry.score += 1 / (60 + index + 1);
      joined.set(item.id, entry);
    }
  return [...joined.values()]
    .sort((x, y) => y.score - x.score || byId(x.item, y.item))
    .map(({ item }) => item);
}

export const lost = (base: string[], other: string[]) =>
  base.filter((id) => !other.includes(id)).length;

export function s10IsDefault(s5: Totals, s10: Totals, s5FullTokens: number) {
  return (
    s10.meanTokens <= s5FullTokens &&
    lost(s5.files, s10.files) === 0 &&
    lost(s5.chunks, s10.chunks) === 0
  );
}

export function worthHoldout(s10: Totals, candidate: Totals) {
  return (
    candidate.chunks.length - s10.chunks.length >= 4 &&
    lost(s10.chunks, candidate.chunks) <= 2
  );
}

export function bestCandidate(
  s10: Totals,
  results: Record<Candidate, Totals>,
): Candidate | undefined {
  return (['D10', 'H10'] as const)
    .filter((method) => worthHoldout(s10, results[method]))
    .sort(
      (x, y) =>
        results[y].chunks.length - results[x].chunks.length ||
        lost(s10.chunks, results[x].chunks) -
          lost(s10.chunks, results[y].chunks) ||
        results[x].meanTokens - results[y].meanTokens,
    )[0];
}
