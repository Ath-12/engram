// The JSON reply that this test measured. `search_memory` sends text now, so
// this copy only keeps the results repeatable.
import type {
  ReadOnlySearchResult,
  SearchResult,
} from '../../packages/core/src/index.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';

interface CompactSource {
  label: string;
  heading?: string;
  time?: string;
  locator?: string;
  chunk_id?: string;
}
interface CompactClaim {
  id: string;
  text: string;
  sources: CompactSource[];
}
interface CompactReply {
  brain?: string;
  notes: (CompactClaim & {
    open_contradictions?: (CompactClaim | { outside_search: true })[];
  })[];
  empty_reason?: string;
  proof: {
    tokens_returned: number;
    whole_library_tokens: number;
    searched_brain_tokens?: number;
    contributing_brains_tokens?: number;
  };
}
type References = ReadOnlySearchResult['notes'][number]['source_references'];

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

function compactSources(references: References): CompactSource[] {
  // A chunk is the smallest part read_source_passage can choose.
  const chunks = [
    ...new Map(references.map((ref) => [ref.chunk_id, ref])).values(),
  ];
  return chunks.map(({ source_label, chunk_id, locator }) => {
    const { heading, start_ms, end_ms, manual_locator } = locator;
    return {
      label: source_label,
      ...(heading && { heading }),
      ...(start_ms !== undefined && {
        time:
          end_ms === undefined
            ? clock(start_ms)
            : `${clock(start_ms)}-${clock(end_ms)}`,
      }),
      ...(manual_locator && { locator: manual_locator }),
      ...(chunks.length > 1 && { chunk_id }),
    };
  });
}

/** Keeps what an agent needs from a search result and counts that reply. */
export function compactSearch({
  brain,
  notes,
  proof,
  empty_reason,
}: SearchResult | ReadOnlySearchResult): CompactReply {
  const build = (tokens_returned: number): CompactReply => ({
    ...(brain && { brain: brain.name }),
    notes: notes.map(
      ({ id, text, source_references, open_contradictions }) => ({
        id,
        text,
        sources: compactSources(source_references),
        ...(open_contradictions.length > 0 && {
          open_contradictions: open_contradictions.map(({ other_claim }) =>
            other_claim
              ? {
                  id: other_claim.id,
                  text: other_claim.text,
                  sources: compactSources(other_claim.source_references),
                }
              : { outside_search: true as const },
          ),
        }),
      }),
    ),
    ...(empty_reason && { empty_reason }),
    proof: {
      tokens_returned,
      whole_library_tokens: proof.whole_library_baseline.tokens,
      ...(proof.searched_brain_baseline
        ? { searched_brain_tokens: proof.searched_brain_baseline.tokens }
        : {
            contributing_brains_tokens:
              proof.contributing_brains_baseline.tokens,
          }),
    },
  });
  // The reply contains its own count. A longer number only ever adds tokens,
  // so counting again settles after a few rounds.
  let reply = build(0);
  for (;;) {
    const tokens = countTokens(JSON.stringify(reply));
    if (tokens === reply.proof.tokens_returned) return reply;
    reply = build(tokens);
  }
}
