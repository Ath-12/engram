import { expect, test } from 'vitest';
import { judge, type NeedResult } from './score.ts';

const make = (both: number, gained: number, lost: number): NeedResult[] =>
  [
    ...Array.from({ length: both }, () => ({ single: true, needs: true })),
    ...Array.from({ length: gained }, () => ({ single: false, needs: true })),
    ...Array.from({ length: lost }, () => ({ single: true, needs: false })),
    { single: false, needs: false },
  ].map((result, index) => ({ id: String(index), ...result }));

test('needs six more covered needs in total and at most one lost', () => {
  expect(judge(make(10, 6, 0))).toEqual({
    total: 17,
    single: 10,
    needs: 16,
    gained: 6,
    lost: 0,
    recommended: true,
  });
  expect(judge(make(10, 7, 1)).recommended).toBe(true);
  expect(judge(make(10, 6, 1)).recommended).toBe(false);
  expect(judge(make(10, 9, 2)).recommended).toBe(false);
  expect(judge(make(20, 5, 0)).recommended).toBe(false);
});
