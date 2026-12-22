const RESULT_LIMIT = 5;

export type RetrievalCase = {
  expected: readonly { sources: readonly string[] }[];
  // Results are in retrieval order. Claim indexes are zero-based within expected.
  results: readonly {
    sourceIds: readonly string[];
    supportedClaimIndexes: readonly number[];
  }[];
};

export function scoreRetrieval(cases: readonly RetrievalCase[]) {
  let answerable = 0;
  let recallSum = 0;
  let reciprocalRankSum = 0;
  let emptyTotal = 0;
  let emptyPassed = 0;

  for (const { expected, results } of cases) {
    if (expected.length === 0) {
      emptyTotal++;
      if (results.length === 0) emptyPassed++;
      continue;
    }

    answerable++;
    const found = new Set<number>();
    for (const [index, result] of results.slice(0, RESULT_LIMIT).entries()) {
      const firstHitPending = found.size === 0;
      for (const claimIndex of result.supportedClaimIndexes) {
        const claim = expected[claimIndex];
        if (claim && claim.sources.some((source) => result.sourceIds.includes(source))) {
          found.add(claimIndex);
        }
      }
      if (firstHitPending && found.size > 0) reciprocalRankSum += 1 / (index + 1);
    }
    recallSum += found.size / expected.length;
  }

  return {
    recallAt5: answerable === 0 ? null : recallSum / answerable,
    mrr: answerable === 0 ? null : reciprocalRankSum / answerable,
    emptyPassed,
    emptyTotal,
  };
}

export function scoreExpectedSourceHits(cases: readonly RetrievalCase[]) {
  let answerable = 0;
  let hits = 0;
  for (const { expected, results } of cases) {
    if (!expected.length) continue;
    answerable++;
    const accepted = new Set(expected.flatMap((claim) => claim.sources));
    if (
      results.slice(0, RESULT_LIMIT).some((result) =>
        result.sourceIds.some((source) => accepted.has(source)),
      )
    ) {
      hits++;
    }
  }
  return answerable === 0 ? null : hits / answerable;
}
