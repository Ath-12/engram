import { describe, expect, it } from 'vitest';
import {
  candidateWins,
  chooseCandidate,
  graphDeservesBiggerTest,
  runHoldout,
  type Totals,
} from './gates.ts';

const ids = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `Q${from + i}`);
const totals = (found: string[], meanTokens = 500): Totals => ({
  found,
  meanTokens,
});
const a5 = totals(ids(0, 20));
const a20 = totals(ids(0, 23));
const wrong = { a5: 3, candidate: 3 };

describe('pass marks', () => {
  it('accepts a candidate exactly on every mark', () => {
    expect(candidateWins(a5, a20, totals(ids(2, 27), 1500), wrong)).toBe(true);
  });
  it.each([
    ['only 4 more than A5', totals(ids(0, 24)), a20, wrong],
    ['only 1 more than A20', totals(ids(0, 25)), totals(ids(0, 24)), wrong],
    ['loses 3', totals(ids(3, 28)), a20, wrong],
    ['too many tokens', totals(ids(0, 30), 1500.1), a20, wrong],
    ['more wrong answers', totals(ids(0, 30)), a20, { a5: 3, candidate: 4 }],
  ])('rejects a candidate that %s', (_, candidate, control, counts) => {
    expect(candidateWins(a5, control, candidate, counts)).toBe(false);
  });
  it('stops early unless a candidate finds 3 more than A5', () => {
    const weak = totals(ids(0, 22));
    const all = { B: weak, C: weak, D: weak, E: weak };
    expect(runHoldout(a5, all)).toBe(false);
    expect(runHoldout(a5, { ...all, D: totals(ids(0, 23)) })).toBe(true);
  });
  it('breaks ties by marks, found, lost, tokens, then B, C, E, D', () => {
    const same = totals(ids(0, 25));
    const all = { B: same, C: same, D: same, E: same };
    expect(chooseCandidate(a5, a20, all)).toBe('B');
    expect(
      chooseCandidate(a5, a20, { ...all, D: totals(ids(0, 25), 400) }),
    ).toBe('D');
    expect(
      chooseCandidate(a5, a20, { ...all, C: totals(ids(0, 30), 9000) }),
    ).toBe('B');
  });
  it('judges the graph on linked questions only', () => {
    const linked = new Set(ids(18, 30));
    const good = totals(ids(1, 23), 999);
    expect(graphDeservesBiggerTest(a5, good, linked)).toBe(true);
    expect(graphDeservesBiggerTest(a5, totals(ids(2, 23), 999), linked)).toBe(
      false,
    );
    expect(graphDeservesBiggerTest(a5, totals(ids(1, 23), 1000), linked)).toBe(
      false,
    );
    expect(graphDeservesBiggerTest(a5, totals(ids(1, 22), 999), linked)).toBe(
      false,
    );
  });
});
