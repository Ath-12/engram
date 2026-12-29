import { expect, test } from 'vitest';
import { library, type Note } from './fixture.ts';
import { checkPicks, index, bm25, mix, compare, outcome } from './score.ts';
test('fixed tuning shape and blind input', () => {
  const { files, notes, questions, packet } = library('tune');
  expect(files).toHaveLength(400);
  expect(files.filter((f) => f.notes.length >= 40)).toHaveLength(30);
  expect(notes).toHaveLength(2965);
  expect(new Set(notes.map((n) => n.id)).size).toBe(notes.length);
  expect(questions.filter((q) => q.hint)).toHaveLength(15);
  expect(questions.filter((q) => q.target)).toHaveLength(45);
  for (const { target } of questions)
    if (target)
      expect(notes.filter((n) => n.text === target.text)).toHaveLength(1);
  expect(notes.some((n) => packet.includes(n.text))).toBe(false);
});
test('reject missing, repeated, extra or unknown picks', () => {
  const picks = Object.fromEntries(
    Array.from({ length: 60 }, (_, i) => [i + 1, []]),
  );
  expect(checkPicks(picks)).toBe(picks);
  for (const ids of [[2, 2], [3, 4, 5, 6], [401], [0], [1.5]])
    expect(() => checkPicks({ ...picks, 1: ids })).toThrow();
  expect(() => checkPicks({})).toThrow();
});
const docs: Note[] = Array.from('abcdefg', (id, i) => ({
  id,
  file: i + 1,
  text: i === 0 ? 'fish fish' : i === 1 ? 'fish pond' : 'tree',
}));
test('BM25 obeys scopes, frequency and zero overlap', () => {
  const idx = index(docs);
  expect(bm25('fish', docs, idx)).toEqual(docs.slice(0, 2));
  expect(bm25('fish', docs.slice(1), idx)).toEqual([docs[1]]);
  expect(bm25('the ocean', docs, idx)).toEqual([]);
});
test('mix keeps the first three, skips duplicates and fills', () => {
  const a = docs.slice(0, 5);
  expect(mix(a, [docs[2], ...docs.slice(5)])).toEqual([
    ...a.slice(0, 3),
    ...docs.slice(5),
  ]);
  expect(mix(a, [docs[6]])).toEqual([...a.slice(0, 3), docs[6], docs[3]]);
  expect(mix(a, [])).toEqual(a);
});
test('file hit is distinct from note hit, all gates use inclusive bounds', () => {
  const row = outcome(
    { q: 1, query: '', target: docs[0], hint: false },
    [{ ...docs[0], id: 'another' }],
    5000,
    0,
  );
  expect([row.file, row.hit]).toEqual([true, false]);
  const a = Array.from({ length: 8 }, (_, q) => ({ ...row, q, hit: q < 2 }));
  const b = a.map((r) => ({ ...r, hit: !r.hit }));
  expect(compare(a, b).win).toBe(true);
  expect(
    compare(
      a,
      b.map((r) => ({ ...r, tokens: 5001 })),
    ).win,
  ).toBe(false);
  expect(compare(a, b.slice().fill(a[2], 2, 3)).gates.gain).toBe(false);
  expect(
    compare(
      a.map((r) => ({ ...r, hit: r.q < 3 })),
      b.map((r) => ({ ...r, hit: r.q >= 3 })),
    ).gates.loss,
  ).toBe(false);
  expect(compare([{ ...row, correctEmpty: true }], [row]).gates.empty).toBe(
    false,
  );
});
