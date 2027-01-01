// The frozen scoring, choice and pass marks. README.md explains them.
// Do not change them.
export const methods = {
  N10: { notes: 10, passages: 0 },
  M1: { notes: 5, passages: 2 },
  M2: { notes: 3, passages: 3 },
} as const;
export type Method = keyof typeof methods;
export type Candidate = Exclude<Method, 'N10'>;
export const methodNames = Object.keys(methods) as Method[];

// Character offsets in the original text of one file.
export interface Place {
  file: string;
  start: number;
  end: number;
}

const shared = (a: Place, b: Place) =>
  a.file === b.file
    ? Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start))
    : 0;

/** The best passages in rank order, without one that overlaps an earlier one. */
export function pickPassages<T extends Place>(
  ranked: readonly T[],
  count: number,
) {
  const chosen: T[] = [];
  for (const passage of ranked) {
    if (chosen.length === count) break;
    if (!chosen.some((other) => shared(passage, other))) chosen.push(passage);
  }
  return chosen;
}

/** A passage holds the evidence only if it contains the whole key quote. */
export const passageHolds = (passage: Place, quote: Place) =>
  passage.file === quote.file &&
  passage.start <= quote.start &&
  passage.end >= quote.end;

/** A note holds it if the quotes share at least half of the shorter one. */
export function noteHolds(saved: Place, quote: Place) {
  const common = shared(saved, quote);
  const shorter = Math.min(saved.end - saved.start, quote.end - quote.start);
  return common > 0 && common * 2 >= shorter;
}

/**
 * Whether several returned passages together hold a quote that none of them
 * holds alone. Spaces between two passages don't matter. This is only counted
 * and never makes a question found.
 */
export function isSplit(
  passages: readonly Place[],
  quote: Place,
  fileText: string,
) {
  if (passages.some((passage) => passageHolds(passage, quote))) return false;
  const inFile = passages.filter(({ file }) => file === quote.file);
  for (let at = quote.start; at < quote.end; at++)
    if (
      /\S/u.test(fileText[at]) &&
      !inFile.some(({ start, end }) => start <= at && at < end)
    )
      return false;
  return true;
}

export interface Returned {
  // Where the saved quotes of the returned notes are.
  notes: readonly Place[];
  passages: readonly Place[];
}

/** Scores one reply. A question with two places needs every quote. */
export function scoreReply(
  quotes: readonly Place[],
  everyPlace: boolean,
  { notes, passages }: Returned,
  textOf: (file: string) => string,
) {
  const held = quotes.map(
    (quote) =>
      passages.some((passage) => passageHolds(passage, quote)) ||
      notes.some((note) => noteHolds(note, quote)),
  );
  const split = quotes.map((quote) =>
    isSplit(passages, quote, textOf(quote.file)),
  );
  const enough = (hits: boolean[]) =>
    hits.length > 0 && (everyPlace ? hits.every(Boolean) : hits.some(Boolean));
  const found = enough(held);
  return {
    found,
    splitQuotes: split.filter(Boolean).length,
    // Missed, but found if the split quotes counted.
    lostToSplit: !found && enough(held.map((hit, i) => hit || split[i])),
  };
}

export interface Totals {
  // IDs of the questions that were found.
  found: string[];
  meanTokens: number;
}

/** How many questions the first list has and the second has not. */
export const lost = (base: readonly string[], other: readonly string[]) =>
  base.filter((id) => !other.includes(id)).length;

export const maxTokenRatio = 1.5;
const withinTokens = (n10: Totals, { meanTokens }: Totals) =>
  meanTokens <= maxTokenRatio * n10.meanTokens;

/** Picks M1 or M2 on tuning. */
export function chooseCandidate(
  n10: Totals,
  results: Record<Candidate, Totals>,
): Candidate {
  const names: Candidate[] = ['M1', 'M2'];
  return names.sort((x, y) => {
    const [a, b] = [results[x], results[y]];
    return (
      Number(withinTokens(n10, b)) - Number(withinTokens(n10, a)) ||
      b.found.length - a.found.length ||
      lost(n10.found, a.found) - lost(n10.found, b.found) ||
      a.meanTokens - b.meanTokens ||
      (x < y ? -1 : 1)
    );
  })[0];
}

/** The pass marks on the 48 questions. All must be true. */
export function passMarks(n10: Totals, candidate: Totals) {
  return {
    atLeast4More: candidate.found.length - n10.found.length >= 4,
    atMost2Lost: lost(n10.found, candidate.found) <= 2,
    atMost1_5TimesTokens: withinTokens(n10, candidate),
  };
}
