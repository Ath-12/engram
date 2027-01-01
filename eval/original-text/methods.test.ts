import { expect, test } from 'vitest';
import {
  chooseCandidate,
  isSplit,
  noteHolds,
  passageHolds,
  passMarks,
  pickPassages,
  scoreReply,
  type Place,
  type Totals,
} from './methods.ts';

const at = (start: number, end: number, file = 'a'): Place => ({
  file,
  start,
  end,
});
const totals = (from: number, to: number, meanTokens = 100): Totals => ({
  found: Array.from({ length: to - from + 1 }, (_, i) => String(from + i)),
  meanTokens,
});

test('skips a passage that overlaps a better one', () => {
  const ranked = [at(0, 10), at(9, 20), at(10, 20), at(5, 8, 'b'), at(30, 40)];
  expect(pickPassages(ranked, 3)).toEqual([ranked[0], ranked[2], ranked[3]]);
  expect(pickPassages(ranked, 9)).toHaveLength(4);
});

test('a passage must hold the whole key quote of the same file', () => {
  expect(passageHolds(at(0, 20), at(0, 20))).toBe(true);
  expect(passageHolds(at(0, 20), at(5, 21))).toBe(false);
  expect(passageHolds(at(0, 20, 'b'), at(5, 10))).toBe(false);
});

test('a note must share at least half of the shorter quote', () => {
  expect(noteHolds(at(0, 20), at(10, 100))).toBe(true);
  expect(noteHolds(at(0, 20), at(11, 100))).toBe(false);
  expect(noteHolds(at(40, 45), at(10, 100))).toBe(true);
  expect(noteHolds(at(0, 20), at(20, 40))).toBe(false);
  expect(noteHolds(at(0, 20, 'b'), at(0, 20))).toBe(false);
});

test('counts a split quote but never as found', () => {
  const text = 'One two. Three four.';
  const quote = at(4, 19);
  const halves = [at(0, 8), at(9, 20)];
  expect(isSplit(halves, quote, text)).toBe(true);
  expect(isSplit([halves[0], at(10, 20)], quote, text)).toBe(false);
  expect(isSplit([at(0, 20), ...halves], quote, text)).toBe(false);
  expect(isSplit([at(0, 8, 'b'), at(9, 20)], quote, text)).toBe(false);
  const score = (notes: Place[]) =>
    scoreReply([quote], false, { notes, passages: halves }, () => text);
  expect(score([])).toEqual({
    found: false,
    splitQuotes: 1,
    lostToSplit: true,
  });
  expect(score([at(4, 12)])).toEqual({
    found: true,
    splitQuotes: 1,
    lostToSplit: false,
  });
});

test('a question with two places needs both, from notes or passages', () => {
  const quotes = [at(0, 10), at(50, 60)];
  const score = (everyPlace: boolean, notes: Place[], passages: Place[]) =>
    scoreReply(quotes, everyPlace, { notes, passages }, () => 'x'.repeat(99))
      .found;
  expect(score(true, [at(0, 10)], [at(45, 70)])).toBe(true);
  expect(score(true, [at(0, 10)], [])).toBe(false);
  expect(score(false, [at(0, 10)], [])).toBe(true);
  expect(score(false, [], [])).toBe(false);
});

test('chooses by token limit, found, lost, tokens and then M1', () => {
  const n10 = totals(1, 10);
  const choose = (M1: Totals, M2: Totals) => chooseCandidate(n10, { M1, M2 });
  expect(choose(totals(1, 11, 150), totals(1, 20, 151))).toBe('M1');
  expect(choose(totals(1, 11, 160), totals(1, 20, 170))).toBe('M2');
  expect(choose(totals(1, 11), totals(1, 12, 149))).toBe('M2');
  expect(choose(totals(2, 13), totals(1, 12, 149))).toBe('M2');
  expect(choose(totals(1, 12, 120), totals(1, 12, 110))).toBe('M2');
  expect(choose(totals(1, 12), totals(1, 12))).toBe('M1');
});

test('the pass marks hold at their exact limits', () => {
  const n10 = totals(1, 20);
  expect(passMarks(n10, totals(3, 26, 150))).toEqual({
    atLeast4More: true,
    atMost2Lost: true,
    atMost1_5TimesTokens: true,
  });
  expect(passMarks(n10, totals(4, 26, 151))).toEqual({
    atLeast4More: false,
    atMost2Lost: false,
    atMost1_5TimesTokens: false,
  });
});
