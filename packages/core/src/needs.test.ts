import { expect, test } from 'vitest';
import { shareNotes } from './needs.ts';

const list = (...ids: string[]) => ids.map((id) => ({ id }));
const many = (name: string, count: number) =>
  list(...Array.from({ length: count }, (_, i) => `${name}${i + 1}`));
const picked = (lists: { id: string }[][], k: number) =>
  shareNotes(lists, k).map(({ note, needs }) => `${note.id}:${needs.join()}`);
const serving = (lists: { id: string }[][], k: number) =>
  lists.map(
    (_, i) =>
      shareNotes(lists, k).filter(({ needs }) => needs.includes(i + 1)).length,
  );

test('shares ten places as 4, 3 and 3 however strong one need is', () => {
  const lists = [many('a', 10), many('b', 10), many('c', 10)];
  expect(serving(lists, 10)).toEqual([4, 3, 3]);
  expect(picked(lists, 10).slice(0, 4)).toEqual([
    'a1:1',
    'b1:2',
    'c1:3',
    'a2:1',
  ]);
});

test('gives places that a need cannot use to the others', () => {
  expect(serving([many('a', 10), [], many('c', 1)], 10)).toEqual([9, 0, 1]);
  expect(serving([many('a', 2), many('b', 3)], 10)).toEqual([2, 3]);
});

test('returns nothing when every need is empty', () => {
  expect(shareNotes([[], [], []], 10)).toEqual([]);
});

test('counts a note that two needs found once and marks both', () => {
  expect(picked([list('x', 'a'), list('x', 'b', 'c')], 4)).toEqual([
    'x:1,2',
    'b:2',
    'a:1',
    'c:2',
  ]);
  // The second need has nothing else, and is still served.
  expect(picked([list('x', 'a'), list('x')], 2)).toEqual(['x:1,2', 'a:1']);
});

test('keeps the order of a single need', () => {
  expect(picked([list('b', 'a', 'c')], 2)).toEqual(['b:1', 'a:1']);
});
