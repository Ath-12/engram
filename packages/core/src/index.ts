export const projectName = 'Engram';
export { searchMemory } from './search.ts';
export type { SearchInput, SearchRuntime, SearchResult } from './search.ts';
export { ingestSource, addManualNote, IngestError } from './ingest.ts';
export type { IngestInput, IngestRuntime, ManualNoteInput } from './ingest.ts';
export { createIngestPool } from './ingest-store.ts';

export {
  createImportProvider,
  createLlmProvider,
  LlmProviderError,
} from './provider.ts';
export type {
  ChatMessage,
  GenerateRequest,
  GenerateResult,
  LlmProvider,
  LlmProviderAttempt,
  ImportProvider,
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
