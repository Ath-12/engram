import type { Pool } from 'pg';
import { withBrainRead } from './brains.ts';
import { ImportInputError, resolveImportRoot } from './ingest.ts';
import { passageAround } from './passage.ts';
import { findOriginals } from './repair.ts';
import { loadPassageReferences } from './search-store.ts';
import { countTokens } from './tokenizer.ts';

export const passageTokens = { default: 300, min: 50, max: 800 } as const;

const messages = {
  unknown_id: 'No searchable note matches these IDs.',
  ambiguous_id:
    'Two notes or chunks start with this short ID. Search again with query and full: true, then pass the full ID.',
  no_original_file:
    'This note was written by hand, so it has no original file to open.',
  source_unavailable:
    'The original file is missing from the import folder or has changed since it was imported.',
} as const;

export class PassageError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
  }
}

export interface PassageInput {
  noteId: string;
  sourceId?: string;
  chunkId?: string;
  maxTokens?: number;
  importRoot: string;
}

async function readOriginal(importRoot: string, hash: string) {
  const root = await resolveImportRoot(importRoot).catch((error: unknown) => {
    if (error instanceof ImportInputError)
      throw new PassageError('source_unavailable');
    throw error;
  });
  const copies = (await findOriginals(root, new Set([hash]))).get(hash);
  if (!copies) throw new PassageError('source_unavailable');
  // Copies share one hash, so any of them holds the same bytes.
  const [bytes] = copies.values();
  return bytes;
}

// Cuts at a whole character. Only needed when the quote alone is over the limit.
function cutToTokens(text: string, limit: number) {
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (countTokens(characters.slice(0, middle).join('')) <= limit)
      low = middle;
    else high = middle - 1;
  }
  return characters.slice(0, low).join('');
}

/** Opens the original file around a note's quote. Nothing is stored. */
export async function readSourcePassage(
  {
    noteId,
    sourceId,
    chunkId,
    maxTokens = passageTokens.default,
    importRoot,
  }: PassageInput,
  { pool }: { pool: Pool },
) {
  const references = await withBrainRead(pool, (db) =>
    loadPassageReferences(db, noteId, sourceId ?? null, chunkId ?? null),
  );
  if (!references.length) throw new PassageError('unknown_id');
  const different = (key: 'note_id' | 'chunk_id') =>
    new Set(references.map((reference) => reference[key])).size > 1;
  if (different('note_id') || (chunkId && different('chunk_id')))
    throw new PassageError('ambiguous_id');
  const reference = references.find(({ manual }) => !manual);
  if (!reference) throw new PassageError('no_original_file');

  const bytes = await readOriginal(importRoot, reference.content_sha256);
  const text = bytes.toString('utf8');
  const offset = (byte: number) =>
    bytes.subarray(0, byte).toString('utf8').length;
  const quote = {
    start: offset(reference.start_byte),
    end: offset(reference.end_byte),
  };
  const span = passageAround(text, quote, maxTokens);
  const whole = text.slice(span.start, span.end);
  const trimmed = whole.trim();
  const passage =
    countTokens(trimmed) <= maxTokens
      ? trimmed
      : cutToTokens(trimmed, maxTokens);
  const start = span.start + whole.length - whole.trimStart().length;
  const startByte = Buffer.byteLength(text.slice(0, start));
  const { ordinal, heading, start_ms, end_ms } = reference;
  return {
    source_id: reference.source_id,
    chunk_id: reference.chunk_id,
    source_label: reference.source_label,
    locator: {
      ordinal,
      start_byte: startByte,
      end_byte: startByte + Buffer.byteLength(passage),
      ...(heading !== null && { heading }),
      ...(start_ms !== null && { start_ms }),
      ...(end_ms !== null && { end_ms }),
    },
    token_count: countTokens(passage),
    quote_complete: start + passage.length >= quote.end,
    untrusted_text: passage,
  };
}
