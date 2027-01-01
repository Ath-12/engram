import { expect, test } from 'vitest';
import {
  bestCandidate,
  keywordRanking,
  joinRankings,
  s10IsDefault,
  spreadOverFiles,
  worthHoldout,
  type Totals,
} from './methods.ts';

const ids = (items: { id: string }[]) => items.map(({ id }) => id).join(' ');
const items = (list: string) =>
  list.split(' ').map((id) => ({ id, file: id[0] }));

test('takes two notes per file, then fills empty places in rank order', () => {
  const ranked = items('a1 a2 a3 b1 a4 c1 b2 b3');
  const pick = (k: number) =>
    ids(spreadOverFiles(ranked, ({ file }) => file, k));
  expect(pick(5)).toBe('a1 a2 b1 c1 b2');
  expect(pick(7)).toBe('a1 a2 b1 c1 b2 a3 a4');
  expect(pick(20)).toBe('a1 a2 b1 c1 b2 a3 a4 b3');
});

test('ranks by rare shared words and leaves out notes without any', () => {
  const ranked = keywordRanking('What is the glaze price?', [
    { id: 'n1', text: 'The price of clay went up.' },
    { id: 'n2', text: 'The glaze price is 12.' },
    { id: 'n3', text: 'The price list is on the wall.' },
    { id: 'n4', text: 'What is the plan for it?' },
    { id: 'n5', text: 'Glaze dries slowly.' },
  ]);
  expect(ids(ranked.slice(0, 2))).toBe('n2 n5');
  // Only the word "what" is shared, and that is a stop word.
  expect(ids(ranked)).not.toContain('n4');
});

test('matches BM25 worked out by hand', () => {
  const [hit] = keywordRanking('glaze', [
    { id: 'n1', text: 'glaze glaze kiln' },
    { id: 'n2', text: 'kiln' },
  ]);
  const idf = Math.log(1 + 1.5 / 1.5);
  const length = 1.2 * (0.25 + 0.75 * (3 / 2));
  expect(hit.score).toBeCloseTo((idf * (2 * 2.2)) / (2 + length), 10);
});

test('joins two rankings by place and breaks ties by ID', () => {
  expect(ids(joinRankings(items('a b c'), items('c d')))).toBe('c a b d');
  expect(ids(joinRankings(items('b'), items('a')))).toBe('a b');
});

const totals = (chunks: number[], tokens = 400, files = chunks): Totals => ({
  files: files.map(String),
  chunks: chunks.map(String),
  meanTokens: tokens,
});

test('makes S10 the default only when it is no dearer and loses nothing', () => {
  const s5 = totals([1, 2]);
  expect(s10IsDefault(s5, totals([1, 2, 3], 900), 900)).toBe(true);
  expect(s10IsDefault(s5, totals([1, 2, 3], 901), 900)).toBe(false);
  expect(s10IsDefault(s5, totals([1, 3, 4], 500), 900)).toBe(false);
  expect(s10IsDefault(s5, totals([1, 2], 500, [1]), 900)).toBe(false);
});

test('asks for 4 more key chunks and at most 2 losses', () => {
  const s10 = totals([1, 2, 3, 4]);
  expect(worthHoldout(s10, totals([1, 2, 3, 4, 5, 6, 7, 8]))).toBe(true);
  expect(worthHoldout(s10, totals([1, 2, 3, 4, 5, 6, 7]))).toBe(false);
  expect(worthHoldout(s10, totals([3, 4, 5, 6, 7, 8, 9, 10]))).toBe(true);
  expect(worthHoldout(s10, totals([4, 5, 6, 7, 8, 9, 10, 11]))).toBe(false);
});

test('sends on the better candidate, or none', () => {
  const s10 = totals([1, 2]);
  const six = totals([1, 2, 3, 4, 5, 6]);
  const seven = totals([2, 3, 4, 5, 6, 7, 8], 900);
  expect(bestCandidate(s10, { D10: six, H10: seven })).toBe('H10');
  expect(bestCandidate(s10, { D10: six, H10: s10 })).toBe('D10');
  expect(bestCandidate(s10, { D10: s10, H10: s10 })).toBeUndefined();
  expect(
    bestCandidate(s10, { D10: six, H10: { ...six, meanTokens: 399 } }),
  ).toBe('H10');
});
