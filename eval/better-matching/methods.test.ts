import { expect, test } from 'vitest';
import type { LibraryFile } from '../source-reading/library.ts';
import { prepareSource } from '../../packages/core/src/source.ts';
import {
  candidates,
  chooseCandidate,
  noteTexts,
  passes,
  passMarks,
  rankNotes,
  winner,
  type Candidate,
  type Totals,
} from './methods.ts';
import { counts, questionProblems, type NewQuestion } from './questions.ts';

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const totals = (
  chunks10: string[],
  rest: Partial<Omit<Totals, 'chunks10'>> = {},
): Totals => ({
  chunks10,
  chunks5: chunks10,
  files5: chunks10,
  files10: chunks10,
  ...rest,
});

test('adds the title and heading, and drops the heading first', () => {
  const file = { label: 'Price list - hall.md', heading: 'Deposits' };
  expect(noteTexts('It is 40.', true, file)).toEqual([
    'Price list - hall\nDeposits\nIt is 40.',
    'Price list - hall\nIt is 40.',
    'It is 40.',
  ]);
  expect(noteTexts('It is 40.', true, { label: 'call.txt' })).toEqual([
    'call\nIt is 40.',
    'It is 40.',
  ]);
  expect(noteTexts('It is 40.', false, file)).toEqual(['It is 40.']);
  expect(noteTexts('It is 40.', true)).toEqual(['It is 40.']);
  // A path is not a title.
  expect(noteTexts('It is 40.', true, { label: 'C:/a/b.md' })).toEqual([
    'It is 40.',
  ]);
});

test('ranks by 85% meaning and 15% shared words, without a cutoff', () => {
  const notes = [
    { id: 'far', text: 'Nothing here.', vector: [0, 1] },
    { id: 'near', text: 'Nothing here.', vector: [0.9, 0] },
    { id: 'words', text: 'The glaze price.', vector: [0.8, 0] },
  ];
  const ranked = rankNotes('glaze price?', [1, 0], notes);
  expect(ranked.map(({ id }) => id)).toEqual(['words', 'near', 'far']);
  expect(ranked[0].rerank_score).toBeCloseTo(0.85 * 0.8 + 0.15, 10);
  expect(ranked[2].rerank_score).toBe(0);
});

const choose = (a: Totals, results: Partial<Record<Candidate, Totals>>) =>
  chooseCandidate(a, {
    ...(Object.fromEntries(
      candidates.map((name) => [name, totals([])]),
    ) as Record<Candidate, Totals>),
    ...results,
  });

test('picks the most key chunks, but prefers B within one question', () => {
  const a = totals(range(1, 5));
  expect(choose(a, { B: totals(range(1, 8)), D: totals(range(1, 10)) })).toBe(
    'D',
  );
  expect(choose(a, { B: totals(range(1, 9)), D: totals(range(1, 10)) })).toBe(
    'B',
  );
});

test('breaks ties by losses, files, top 5 and then the fixed order', () => {
  const a = totals(range(1, 5));
  const ten = totals(range(1, 10));
  expect(choose(a, { C: totals(range(3, 12)), F: ten })).toBe('F');
  expect(choose(a, { C: { ...ten, files10: [] }, F: ten })).toBe('F');
  expect(choose(a, { C: { ...ten, chunks5: [] }, F: ten })).toBe('F');
  expect(choose(a, { C: ten, D: ten, E: ten, F: ten })).toBe('E');
});

test('needs every pass mark', () => {
  const a = totals(range(1, 10));
  const marks = (candidate: Totals, ms = 300) =>
    passes(passMarks(a, candidate, ms));
  expect(marks(totals(range(1, 14)))).toBe(true);
  expect(marks(totals(range(1, 13)))).toBe(false);
  expect(marks(totals(range(3, 16)))).toBe(true);
  expect(marks(totals(range(4, 17)))).toBe(false);
  expect(marks(totals(range(1, 14), { files10: range(1, 9) }))).toBe(false);
  expect(marks(totals(range(1, 14)), 300.1)).toBe(false);
});

test('lets B replace a winner but never rescue a failed candidate', () => {
  const result = (to: number, passed: boolean) => ({
    totals: totals(range(1, to)),
    passed,
  });
  expect(winner('D', result(15, true), result(14, true))).toBe('B');
  expect(winner('D', result(15, true), result(13, true))).toBe('D');
  expect(winner('D', result(15, true), result(14, false))).toBe('D');
  expect(winner('D', result(15, false), result(20, true))).toBeUndefined();
  expect(winner('B', result(15, true), result(15, true))).toBe('B');
});

const text = 'The kiln was fixed in March. It cost 90 euros and took 3 days.\n';
const file = (id: string, kind: LibraryFile['kind']): LibraryFile => ({
  id,
  kind,
  label: `${id}.txt`,
  text,
  source: prepareSource(id, 'text', Buffer.from(text)),
});
const many = (kind: LibraryFile['kind'], count: number) =>
  Array.from({ length: count }, (_, i) => file(`${kind}${i}`, kind));
const library = new Map(
  [
    ...many('transcript', 6),
    ...many('structured', 6),
    ...many('short', 10),
  ].map((entry) => [entry.id, entry]),
);
const good = (): NewQuestion[] =>
  (['transcript', 'structured', 'short'] as const)
    .flatMap((group) =>
      Array.from({ length: counts[group] }, (_, i) => ({
        group,
        detail: group === 'transcript' && i < 12,
        file: `${group}${i % (group === 'short' ? 10 : 6)}`,
      })),
    )
    .map((entry, i) => ({
      ...entry,
      id: `N${String(i + 1).padStart(2, '0')}`,
      question: `what did that oven repair come to, number ${i}?`,
      answer: '90 euros',
      quote: 'It cost 90 euros',
    }));

test('accepts good questions and names problems without showing text', () => {
  expect(good()).toHaveLength(48);
  expect(questionProblems(good(), library)).toEqual([]);
  const broken = (change: Partial<NewQuestion>) =>
    questionProblems(
      good().map((entry, i) => (i ? entry : { ...entry, ...change })),
      library,
    );
  expect(broken({ quote: 'It cost 80 euros' })).toEqual([
    'N01: the quote occurs 0 times in the file',
  ]);
  expect(broken({ quote: 'i' })[0]).toMatch(/occurs \d+ times/u);
  expect(broken({ file: 'missing' })[0]).toBe('N01: unknown file');
  expect(broken({ detail: false })).toEqual(['fewer than 12 detail questions']);
  expect(
    broken({
      question: 'so the kiln was fixed in March?',
      quote: 'The kiln was fixed in March.',
    }),
  ).toEqual(['N01: shares more than 4 words in a row with the quote']);
  expect(
    questionProblems(good().slice(1), library).some((line) =>
      line.startsWith('transcript: 23'),
    ),
  ).toBe(true);
});
