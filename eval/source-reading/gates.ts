// The pass marks. Frozen before any method ran. Do not change them.
export const methods = ['A5', 'A20', 'B', 'C', 'D', 'E', 'G'] as const;
export type Method = (typeof methods)[number];
export const candidates = ['B', 'C', 'E', 'D'] as const; // also the last tie-break
export type Candidate = (typeof candidates)[number];

export interface Totals {
  // IDs of the answerable questions whose whole key fact was found.
  found: string[];
  meanTokens: number;
}

const lost = (base: Totals, other: Totals) =>
  base.found.filter((id) => !other.found.includes(id)).length;

// Marks 1, 2, 3 and 5. Mark 4, wrong final answers, exists on holdout only.
export function retrievalMarks(a5: Totals, a20: Totals, candidate: Totals) {
  return {
    atLeast5MoreThanA5: candidate.found.length - a5.found.length >= 5,
    atLeast2MoreThanA20: candidate.found.length - a20.found.length >= 2,
    atMost2Lost: lost(a5, candidate) <= 2,
    atMost1500Tokens: candidate.meanTokens <= 1500,
  };
}

export function candidateWins(
  a5: Totals,
  a20: Totals,
  candidate: Totals,
  wrong: { a5: number; candidate: number },
) {
  return (
    Object.values(retrievalMarks(a5, a20, candidate)).every(Boolean) &&
    wrong.candidate <= wrong.a5
  );
}

// Most marks passed, most found, fewest lost, fewest tokens, then B, C, E, D.
export function chooseCandidate(
  a5: Totals,
  a20: Totals,
  results: Record<Candidate, Totals>,
): Candidate {
  const passed = (c: Candidate) =>
    Object.values(retrievalMarks(a5, a20, results[c])).filter(Boolean).length;
  return [...candidates].sort(
    (x, y) =>
      passed(y) - passed(x) ||
      results[y].found.length - results[x].found.length ||
      lost(a5, results[x]) - lost(a5, results[y]) ||
      results[x].meanTokens - results[y].meanTokens ||
      candidates.indexOf(x) - candidates.indexOf(y),
  )[0];
}

// Holdout only runs if some candidate finds at least 3 more than A5 on tuning.
export function runHoldout(a5: Totals, results: Record<Candidate, Totals>) {
  return candidates.some((c) => results[c].found.length - a5.found.length >= 3);
}

// Judged separately, and never built in this task.
export function graphDeservesBiggerTest(
  a5: Totals,
  graph: Totals,
  linked: ReadonlySet<string>,
) {
  const count = ({ found }: Totals) =>
    found.filter((id) => linked.has(id)).length;
  const otherLost = a5.found.filter(
    (id) => !linked.has(id) && !graph.found.includes(id),
  ).length;
  return (
    count(graph) - count(a5) >= 3 && otherLost <= 1 && graph.meanTokens < 1000
  );
}
