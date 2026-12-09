import { hasSameEvidence, type DistilledNote } from './distil.ts';

export const maxEmbeddingWordPieces = 256;

export class EmbeddingLengthError extends Error {
  readonly limit = maxEmbeddingWordPieces;

  constructor(readonly wordPieces: number) {
    super(
      `Embedding input has ${wordPieces} word pieces, including special tokens. Shorten the text to fit the ${maxEmbeddingWordPieces}-piece limit.`,
    );
    this.name = 'EmbeddingLengthError';
  }
}

export type Embedder = (text: string) => Promise<number[]>;

export type RedistilNote = (
  note: DistilledNote,
  maxWordPieces: number,
) => Promise<DistilledNote | null>;

export type DistilledEmbeddingResult =
  | { status: 'complete'; note: DistilledNote; vector: number[] }
  | { status: 'needs_review'; chunkId: string; reason: 'invalid_rewrite' }
  | {
      status: 'needs_review';
      chunkId: string;
      reason: 'embedding_too_long';
      wordPieces: number;
      limit: number;
    };

export async function embedDistilledNote(
  note: DistilledNote,
  embed: Embedder,
  redistil: RedistilNote,
): Promise<DistilledEmbeddingResult> {
  try {
    return { status: 'complete', note, vector: await embed(note.text) };
  } catch (error) {
    if (!(error instanceof EmbeddingLengthError)) throw error;
  }

  const { chunkId } = note.citation;
  const rewritten = await redistil(note, maxEmbeddingWordPieces);
  if (!rewritten || !hasSameEvidence(rewritten, note)) {
    return { status: 'needs_review', chunkId, reason: 'invalid_rewrite' };
  }

  try {
    return {
      status: 'complete',
      note: { ...rewritten, citation: note.citation },
      vector: await embed(rewritten.text),
    };
  } catch (error) {
    if (!(error instanceof EmbeddingLengthError)) throw error;
    return {
      status: 'needs_review',
      chunkId,
      reason: 'embedding_too_long',
      wordPieces: error.wordPieces,
      limit: error.limit,
    };
  }
}
