// The frozen indexes, ranking, choice and pass marks. README.md explains them.
// Do not change them.
import { distillationContext } from '../../packages/core/src/distil.ts';
import { rerankCandidates } from '../../packages/core/src/search.ts';
import type { ModelName } from './models.ts';

export const indexes = {
  A: { model: 'minilm', context: false },
  B: { model: 'minilm', context: true },
  C: { model: 'e5', context: false },
  D: { model: 'e5', context: true },
  E: { model: 'bge', context: false },
  F: { model: 'bge', context: true },
} as const satisfies Record<string, { model: ModelName; context: boolean }>;
export type IndexName = keyof typeof indexes;
export type Candidate = Exclude<IndexName, 'A'>;
// The last tie-break, simplest first.
export const candidates = ['B', 'E', 'C', 'F', 'D'] as const;

/**
 * What to embed for a note, best first. If a text is too long for the model,
 * the heading goes first, then the title. The note itself is never cut.
 */
export function noteTexts(
  text: string,
  context: boolean,
  file?: { label: string; heading?: string | null },
) {
  if (!context || !file) return [text];
  // The same clean-up as on import: no file extension or paths, 160 characters.
  const { title, heading } = distillationContext(
    file.label,
    file.heading ?? undefined,
  );
  // "Source" is the clean-up's stand-in for a label it cannot use.
  const name = title === 'Source' ? [] : [title];
  return [
    ...(heading ? [[...name, heading, text].join('\n')] : []),
    ...(name.length ? [[...name, text].join('\n')] : []),
    text,
  ];
}

/** The production score and order, without the 0.30 cutoff. */
export function rankNotes<
  T extends { id: string; text: string; vector: readonly number[] },
>(question: string, vector: readonly number[], notes: readonly T[], k = 10) {
  return rerankCandidates(
    question,
    notes.map((note) => ({
      ...note,
      similarity: note.vector.reduce(
        (sum, value, i) => sum + value * vector[i],
        0,
      ),
    })),
    k,
  );
}

export interface Totals {
  // IDs of the questions that were reached.
  files5: string[];
  files10: string[];
  chunks5: string[];
  chunks10: string[];
}

export const lost = (base: string[], other: string[]) =>
  base.filter((id) => !other.includes(id)).length;

const isNewModel = (name: Candidate) => name !== 'B';

// B is simpler, so a new model has to beat it by more than one question.
const closeToB = (b: Totals, candidate: Totals) =>
  candidate.chunks10.length - b.chunks10.length <= 1;

/** Picks one candidate on tuning. */
export function chooseCandidate(
  a: Totals,
  results: Record<Candidate, Totals>,
): Candidate {
  const best = [...candidates].sort(
    (x, y) =>
      results[y].chunks10.length - results[x].chunks10.length ||
      lost(a.chunks10, results[x].chunks10) -
        lost(a.chunks10, results[y].chunks10) ||
      results[y].files10.length - results[x].files10.length ||
      results[y].chunks5.length - results[x].chunks5.length ||
      candidates.indexOf(x) - candidates.indexOf(y),
  )[0];
  return isNewModel(best) && closeToB(results.B, results[best]) ? 'B' : best;
}

export const maxQuestionMs = 300;

/** The pass marks on the holdout, on the top 10. */
export function passMarks(a: Totals, candidate: Totals, slowestMs: number) {
  return {
    atLeast4MoreChunks: candidate.chunks10.length - a.chunks10.length >= 4,
    atMost2Lost: lost(a.chunks10, candidate.chunks10) <= 2,
    noFewerFiles: candidate.files10.length >= a.files10.length,
    atMost300Ms: slowestMs <= maxQuestionMs,
  };
}
export const passes = (marks: ReturnType<typeof passMarks>) =>
  Object.values(marks).every(Boolean);

/**
 * The holdout's verdict. B can replace a candidate that passed, if B passed
 * too. It can never rescue a candidate that failed.
 */
export function winner(
  name: Candidate,
  candidate: { totals: Totals; passed: boolean },
  b: { totals: Totals; passed: boolean },
): Candidate | undefined {
  if (!candidate.passed) return undefined;
  return isNewModel(name) && b.passed && closeToB(b.totals, candidate.totals)
    ? 'B'
    : name;
}
