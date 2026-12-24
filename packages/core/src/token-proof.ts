import type { Evidence } from './search-store.ts';
import { countTokens, tokenizerName } from './tokenizer.ts';

type MemoryContent = Pick<
  Evidence,
  'source_references' | 'open_contradictions'
> & {
  text: string;
};

// Count compact JSON in result order: each note's text, full source references
// (IDs, labels and locators), and each inline opposing claim's text, references
// and rationale. JSON keys, punctuation and escaping are part of the count.
// Omit flag-only entries, note and flag IDs, ranks, scores, routing, proof and
// transport framing. An empty result contributes zero tokens.
export function serializeMemoryContent(notes: readonly MemoryContent[]) {
  if (notes.length === 0) return '';
  return JSON.stringify(
    notes.map(({ text, source_references, open_contradictions }) => ({
      text,
      source_references,
      open_contradictions: open_contradictions.flatMap(
        ({ other_claim, rationale }) =>
          other_claim
            ? [
                {
                  other_claim: {
                    text: other_claim.text,
                    source_references: other_claim.source_references,
                  },
                  rationale,
                },
              ]
            : [],
      ),
    })),
  );
}

export function calculateBaselineSavings(tokens: number, returned: number) {
  const tokens_saved = tokens - returned;
  return {
    tokens,
    tokens_saved,
    percent_saved: tokens === 0 ? null : (100 * tokens_saved) / tokens,
  };
}

export function buildTokenProof(
  notes: readonly MemoryContent[],
  wholeLibrary: number,
  scopedTokens: number,
  mode: 'automatic' | 'explicit' = 'explicit',
) {
  const tokens_returned = countTokens(serializeMemoryContent(notes));
  const secondary = calculateBaselineSavings(scopedTokens, tokens_returned);
  const shared = {
    tokenizer: tokenizerName,
    tokens_returned,
    whole_library_baseline: calculateBaselineSavings(
      wholeLibrary,
      tokens_returned,
    ),
  };
  type Savings = ReturnType<typeof calculateBaselineSavings>;
  const scoped:
    | { contributing_brains_baseline: Savings; searched_brain_baseline?: never }
    | {
        searched_brain_baseline: Savings;
        contributing_brains_baseline?: never;
      } =
    mode === 'automatic'
      ? { contributing_brains_baseline: secondary }
      : { searched_brain_baseline: secondary };
  return { ...shared, ...scoped };
}
