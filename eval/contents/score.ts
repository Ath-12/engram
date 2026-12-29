import assert from 'node:assert/strict';
import type { Note, Question } from './fixture.ts';
import { meaningfulTerms } from '../../packages/core/src/search.ts';

export type Picks = Record<number, number[]>;
export function checkPicks(picks: Picks) {
  assert.deepEqual(
    Object.keys(picks),
    Array.from({ length: 60 }, (_, i) => String(i + 1)),
  );
  for (const ids of Object.values(picks)) {
    assert(
      Array.isArray(ids) && ids.length <= 3 && new Set(ids).size === ids.length,
    );
    assert(ids.every((id) => Number.isInteger(id) && id >= 1 && id <= 400));
  }
  return picks;
}

// Keep repetitions for term frequency. Apply the production stop list.
export function index(notes: Note[]) {
  return new Map(
    notes.map((note) => {
      const words =
        note.text
          .normalize('NFKC')
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu) ?? [];
      const terms = meaningfulTerms(note.text);
      const tf = new Map<string, number>();
      let length = 0;
      for (const word of words)
        if (terms.has(word)) {
          length++;
          tf.set(word, (tf.get(word) ?? 0) + 1);
        }
      return [note.id, { tf, length }] as const;
    }),
  );
}
export function bm25(
  query: string,
  scope: Note[],
  docs: ReturnType<typeof index>,
) {
  if (!scope.length) return [];
  const n = scope.length;
  const average =
    scope.reduce((a, b) => a + docs.get(b.id)!.length, 0) / n || 1;
  const terms = Array.from(meaningfulTerms(query), (term) => {
    const df = scope.filter((note) => docs.get(note.id)!.tf.has(term)).length;
    return { term, idf: Math.log1p((n - df + 0.5) / (df + 0.5)) };
  });
  return scope
    .map((note) => {
      const { tf, length } = docs.get(note.id)!;
      let score = 0;
      for (const { term, idf } of terms) {
        const f = tf.get(term) ?? 0;
        score +=
          (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * length) / average));
      }
      return { note, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.note.id.localeCompare(b.note.id))
    .slice(0, 5)
    .map((r) => r.note);
}
export function mix(all: Note[], local: Note[]) {
  return [
    ...new Map(
      [...all.slice(0, 3), ...local, ...all].map((n) => [n.id, n]),
    ).values(),
  ].slice(0, 5);
}
export function outcome(
  { q, hint, target }: Question,
  results: Note[],
  tokens: number,
  ms: number,
) {
  return {
    q,
    hint,
    target: target?.id ?? null,
    ids: results.map((n) => n.id),
    hit: results.some((n) => n.id === target?.id),
    file: results.some((n) => n.file === target?.file),
    wrongEmpty: !!target && !results.length,
    correctEmpty: !target && !results.length,
    tokens,
    ms,
  };
}
export type Row = ReturnType<typeof outcome>;
export function summarize(rows: Row[]) {
  const count = (field: 'hit' | 'file' | 'wrongEmpty' | 'correctEmpty') =>
    rows.filter((r) => r[field]).length;
  const mean = (field: 'tokens' | 'ms') =>
    rows.reduce((a, b) => a + b[field], 0) / rows.length;
  return {
    hit: count('hit'),
    file: count('file'),
    wrongEmpty: count('wrongEmpty'),
    correctEmpty: count('correctEmpty'),
    tokens: mean('tokens'),
    ms: mean('ms'),
  };
}
export function compare(a: Row[], b: Row[]) {
  assert.deepEqual(
    a.map((r) => r.q),
    b.map((r) => r.q),
  );
  const baseline = summarize(a),
    candidate = summarize(b);
  const losses = a.filter((r, i) => r.hit && !b[i].hit).map((r) => r.q);
  const gains = b.filter((r, i) => r.hit && !a[i].hit).map((r) => r.q);
  const gates = {
    gain: candidate.hit >= baseline.hit + 4,
    loss: losses.length <= 2,
    empty: candidate.correctEmpty >= baseline.correctEmpty,
    cost: candidate.tokens <= 5000,
  };
  return { gains, losses, gates, win: Object.values(gates).every(Boolean) };
}
export const candidates = ['B', 'C', 'D', 'E'] as const;
export type Candidate = (typeof candidates)[number];
export function select(a: Row[], runs: Record<Candidate, Row[]>) {
  return candidates
    .map((method) => ({
      method,
      ...summarize(runs[method]),
      ...compare(a, runs[method]),
    }))
    .sort(
      (x, y) =>
        Number(y.win) - Number(x.win) ||
        y.hit - x.hit ||
        x.losses.length - y.losses.length ||
        y.correctEmpty - x.correctEmpty ||
        x.wrongEmpty - y.wrongEmpty ||
        x.tokens - y.tokens,
    )[0].method;
}
