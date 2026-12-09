export const projectName = 'Engram';

export { createLlmProvider, LlmProviderError } from './provider.ts';
export type {
  ChatMessage,
  GenerateRequest,
  GenerateResult,
  LlmProvider,
  LlmProviderAttempt,
} from './provider.ts';
export { prepareSource, readSourceFile } from './source.ts';
export type { PreparedSource } from './source.ts';
export type { PassageLocator, SourceChunk, SourceFormat } from './chunk.ts';
export { distilChunk, redistilOversizedNote } from './distil.ts';
export type {
  DistillationInput,
  DistillationResult,
  DistillationReview,
  DistilledCitation,
  DistilledNote,
  DroppedDistillationNote,
} from './distil.ts';
export {
  embedDistilledNote,
  EmbeddingLengthError,
  maxEmbeddingWordPieces,
} from './embed.ts';
export type {
  DistilledEmbeddingResult,
  Embedder,
  RedistilNote,
} from './embed.ts';
