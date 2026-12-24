import { expect, test } from 'vitest';
import { countTokens } from './tokenizer.ts';
import {
  buildTokenProof,
  calculateBaselineSavings,
  serializeMemoryContent,
} from './token-proof.ts';

test('a controlled 400-token projection yields both exact advertised comparisons', () => {
  const notes = [
    {
      text: 'a' + ' a'.repeat(383),
      source_references: [],
      open_contradictions: [],
    },
  ];
  expect(buildTokenProof(notes, 20_000, 4_000)).toEqual({
    tokenizer: 'o200k_base',
    tokens_returned: 400,
    whole_library_baseline: {
      tokens: 20_000,
      tokens_saved: 19_600,
      percent_saved: 98,
    },
    searched_brain_baseline: {
      tokens: 4_000,
      tokens_saved: 3_600,
      percent_saved: 90,
    },
  });
});

test('counts the projected content once and excludes response metadata', () => {
  const reference = {
    source_id: 'source',
    source_label: 'Synthetic reference',
    chunk_id: 'chunk',
    locator: { ordinal: 0, start_byte: 0, end_byte: 40, heading: 'Section' },
  };
  const note = {
    id: 'note',
    rank: 4,
    similarity: 0.5,
    rerank_score: 0.7,
    brain_id: 'brain',
    route_reason: 'Automatic selection',
    text: 'Prefer "short" headings.',
    source_references: [reference],
    open_contradictions: [
      { id: 'hidden' },
      {
        id: 'flag',
        other_claim: {
          id: 'opposing-note',
          text: 'Use descriptive headings.',
          source_references: [reference],
        },
        rationale: 'Different recommendations.',
      },
    ],
  };
  const projected = JSON.stringify([
    {
      text: note.text,
      source_references: [reference],
      open_contradictions: [
        {
          other_claim: {
            text: 'Use descriptive headings.',
            source_references: [reference],
          },
          rationale: 'Different recommendations.',
        },
      ],
    },
  ]);
  expect(serializeMemoryContent([note])).toBe(projected);
  const count = buildTokenProof([note], 200, 100).tokens_returned;
  expect(count).toBe(countTokens(projected));
  const changedMetadata = { ...note, rank: 1, route_reason: 'Another route' };
  expect(buildTokenProof([changedMetadata], 200, 100).tokens_returned).toBe(
    count,
  );
  expect(
    buildTokenProof([{ ...note, open_contradictions: [] }], 200, 100)
      .tokens_returned,
  ).toBeLessThan(count);
});

test('keeps exact-count percentages unrounded and handles unavailable percentages and increases', () => {
  expect(calculateBaselineSavings(3, 2)).toEqual({
    tokens: 3,
    tokens_saved: 1,
    percent_saved: 100 / 3,
  });
  expect(calculateBaselineSavings(0, 2)).toEqual({
    tokens: 0,
    tokens_saved: -2,
    percent_saved: null,
  });
  const empty = buildTokenProof([], 200, 0, 'automatic');
  expect(empty).not.toHaveProperty('searched_brain_baseline');
  expect(empty.contributing_brains_baseline).toEqual({
    tokens: 0,
    tokens_saved: 0,
    percent_saved: null,
  });
  expect(buildTokenProof([], 0, 0)).toEqual({
    tokenizer: 'o200k_base',
    tokens_returned: 0,
    whole_library_baseline: { tokens: 0, tokens_saved: 0, percent_saved: null },
    searched_brain_baseline: {
      tokens: 0,
      tokens_saved: 0,
      percent_saved: null,
    },
  });
  expect(calculateBaselineSavings(10, 15)).toEqual({
    tokens: 10,
    tokens_saved: -5,
    percent_saved: -50,
  });
});
