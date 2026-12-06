import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreRetrieval, type RetrievalCase } from './score.ts';

const first: RetrievalCase = {
  expected: [{ sources: ['file-01'] }, { sources: ['file-02'] }],
  results: [
    { sourceIds: ['file-01'], supportedClaimIndexes: [0] },
    { sourceIds: ['file-01'], supportedClaimIndexes: [0] },
  ],
};

const fourth: RetrievalCase = {
  expected: [{ sources: ['file-02', 'file-03'] }, { sources: ['file-04'] }],
  results: [
    { sourceIds: ['file-07'], supportedClaimIndexes: [] },
    { sourceIds: ['file-06'], supportedClaimIndexes: [] },
    { sourceIds: ['file-05'], supportedClaimIndexes: [] },
    { sourceIds: ['file-03', 'file-04'], supportedClaimIndexes: [0, 1] },
  ],
};

const miss: RetrievalCase = {
  expected: [{ sources: ['file-01'] }],
  results: [
    { sourceIds: ['file-02'], supportedClaimIndexes: [0] },
    { sourceIds: ['file-01'], supportedClaimIndexes: [] },
    { sourceIds: ['file-03'], supportedClaimIndexes: [] },
    { sourceIds: ['file-04'], supportedClaimIndexes: [] },
    { sourceIds: ['file-05'], supportedClaimIndexes: [] },
    { sourceIds: ['file-01'], supportedClaimIndexes: [0] },
  ],
};

const empty: RetrievalCase = { expected: [], results: [] };

test('scores first and fourth ranks, deduplicates claims, and ignores rank six', () => {
  assert.deepEqual(scoreRetrieval([first]), {
    recallAt5: 0.5, mrr: 1, emptyPassed: 0, emptyTotal: 0,
  });
  assert.deepEqual(scoreRetrieval([fourth]), {
    recallAt5: 1, mrr: 0.25, emptyPassed: 0, emptyTotal: 0,
  });
  assert.deepEqual(scoreRetrieval([miss]), {
    recallAt5: 0, mrr: 0, emptyPassed: 0, emptyTotal: 0,
  });
  assert.deepEqual(scoreRetrieval([first, fourth, miss, empty]), {
    recallAt5: 0.5, mrr: 5 / 12, emptyPassed: 1, emptyTotal: 1,
  });
});

test('an unanswerable query passes only when retrieval returns zero notes', () => {
  assert.deepEqual(scoreRetrieval([empty, { expected: [], results: miss.results }]), {
    recallAt5: null, mrr: null, emptyPassed: 1, emptyTotal: 2,
  });
});
