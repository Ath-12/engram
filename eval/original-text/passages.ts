// Cuts original files into passages, ranks them on their own and writes notes
// and passages in the text format of `search_memory`.
import { createHash } from 'node:crypto';
import {
  EmbeddingLengthError,
  type Embedder,
} from '../../packages/core/src/embed.ts';
import type { Span } from '../../packages/core/src/passage.ts';
import { rerankCandidates } from '../../packages/core/src/search.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { searchReply, type ReplyInput } from '../../packages/mcp/src/reply.ts';
import type { LibraryFile } from '../source-reading/library.ts';
import {
  cutoff,
  cutPassages,
  passageTokens,
} from '../source-reading/search.ts';
import type { Place } from './methods.ts';

export type ReplyNote = ReplyInput['notes'][number];
export interface Passage extends Place {
  id: string;
  text: string;
  vector: number[];
  reference: ReplyNote['source_references'][number];
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

// Made-up IDs in the real form, because IDs cost tokens.
export function uuid(name: string) {
  const hex = createHash('sha256').update(name).digest('hex');
  return hex
    .slice(0, 32)
    .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/u, '$1-$2-4$3-a$4-$5');
}

// Where to halve a text that is too long: at the sentence end nearest to the
// middle. One sentence alone is halved at a space.
function cutPoint(text: string) {
  const middle = text.length / 2;
  const nearest = (points: number[]) =>
    points
      .filter((at) => text.slice(0, at).trim() && text.slice(at).trim())
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  const pair = /[\uD800-\uDBFF]/u.test(text[Math.floor(middle) - 1]) ? 1 : 0;
  return (
    nearest([...sentences.segment(text)].map(({ index }) => index)) ??
    nearest([...text.matchAll(/\s+/gu)].map(({ index }) => index)) ??
    Math.floor(middle) + pair
  );
}

async function embedSpan(
  text: string,
  { start, end }: Span,
  embed: Embedder,
): Promise<(Span & { vector: number[] })[]> {
  const raw = text.slice(start, end);
  const body = raw.trim();
  if (!/[\p{L}\p{N}]/u.test(body)) return [];
  const from = start + raw.indexOf(body);
  const to = from + body.length;
  if (countTokens(body) <= passageTokens)
    try {
      return [{ start: from, end: to, vector: await embed(body) }];
    } catch (error) {
      // Some texts need more word pieces than tokens.
      if (!(error instanceof EmbeddingLengthError)) throw error;
    }
  const at = from + cutPoint(body);
  return [
    ...(await embedSpan(text, { start: from, end: at }, embed)),
    ...(await embedSpan(text, { start: at, end: to }, embed)),
  ];
}

/** Cuts one file into passages of at most 180 tokens and embeds them. */
export async function makePassages(
  file: Pick<LibraryFile, 'id' | 'label' | 'text' | 'source'>,
  embed: Embedder,
): Promise<Passage[]> {
  const bytes = Buffer.from(file.text);
  const chunks = file.source.chunks.map(({ ordinal, locator }) => ({
    ordinal,
    locator,
    end: bytes.subarray(0, locator.endByte).toString().length,
  }));
  const passages: Passage[] = [];
  for (const span of cutPassages(file as LibraryFile))
    for (const { start, end, vector } of await embedSpan(
      file.text,
      span,
      embed,
    )) {
      const chunk = chunks.find((chunk) => chunk.end >= end)!;
      const { heading, timestamp } = chunk.locator;
      const startByte = Buffer.byteLength(file.text.slice(0, start));
      const text = file.text.slice(start, end);
      passages.push({
        id: `${file.id}@${String(start).padStart(9, '0')}`,
        file: file.id,
        start,
        end,
        text,
        vector,
        reference: {
          source_id: uuid(`source ${file.id}`),
          source_label: file.label,
          chunk_id: uuid(`chunk ${file.id} ${chunk.ordinal}`),
          locator: {
            ordinal: chunk.ordinal,
            start_byte: startByte,
            end_byte: startByte + Buffer.byteLength(text),
            ...(heading && { heading }),
            ...(timestamp && {
              start_ms: timestamp.startMs,
              end_ms: timestamp.endMs,
            }),
          },
        },
      });
    }
  return passages;
}

/** Today's cutoff, score and order, for notes and for passages. */
export const rank = <
  T extends { id: string; text: string; vector: readonly number[] },
>(
  query: string,
  vector: readonly number[],
  items: readonly T[],
) =>
  rerankCandidates(
    query,
    items.flatMap((item) => {
      const similarity = item.vector.reduce(
        (sum, value, i) => sum + value * vector[i],
        0,
      );
      return similarity > cutoff ? [{ ...item, similarity }] : [];
    }),
    items.length,
  );

/**
 * The whole reply as an agent would read it. A passage takes the place of a
 * note, under its file and time, and is marked as original text.
 */
export const writeReply = (
  notes: readonly ReplyNote[],
  passages: readonly Passage[],
  libraryTokens: number,
) =>
  searchReply({
    brain: null,
    notes: [
      ...notes,
      ...passages.map(({ id, text, reference }) => ({
        id: uuid(`passage ${id}`),
        text: `Original text: ${text}`,
        source_references: [reference],
        open_contradictions: [],
      })),
    ],
    empty_reason:
      'No note in the library scored above the 0.30 similarity cutoff.',
    proof: { whole_library_baseline: { tokens: libraryTokens } },
  });
