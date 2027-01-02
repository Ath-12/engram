export {
  listOpenContradictions,
  resolveContradiction,
  ContradictionError,
} from './contradictions.ts';
export type {
  ResolveContradictionInput,
  ContradictionSummary,
} from './contradictions.ts';
export const projectName = 'Engram';
export { needLimits } from './needs.ts';
export { searchMemory, searchNeeds } from './search.ts';
export type {
  SearchNeed,
  SearchInput,
  SearchRuntime,
  SearchResult,
  ReadOnlySearchResult,
} from './search.ts';
export {
  ingestSource,
  correctSource,
  addManualNote,
  IngestError,
  ImportInputError,
} from './ingest.ts';
export type {
  IngestInput,
  IngestRuntime,
  ManualNoteInput,
  CorrectSourceInput,
  NoteOutcome,
} from './ingest.ts';
export { retireSource, getSourceHistory } from './source-lifecycle.ts';
export type { RetireSourceInput } from './source-lifecycle.ts';
export {
  createIngestPool,
  ManualRequestConflictError,
} from './ingest-store.ts';
export {
  listBrains,
  getBrain,
  listNoteCoordinates,
  loadBrainMap,
  displayBrainNames,
  listLibraryFiles,
  loadFileNotes,
  loadTopicLinks,
  loadBrainExamples,
  loadMapLabelTexts,
  getMapNote,
  BrainInputError,
} from './brains.ts';
export {
  AmbiguousGroupError,
  groupPageLimit,
  loadMainBrainMap,
  nameKey,
  oneLine,
  openMainBrain,
  UnknownGroupError,
  UnknownMainBrainError,
  unsortedBrain,
} from './main-brains.ts';
export type {
  MainBrain,
  MainBrainGroupNotes,
  MainBrainGroups,
  OpenMainBrainInput,
} from './main-brains.ts';
export {
  getGalaxyNote,
  loadGalaxyLabelTexts,
  loadMainBrainExamples,
  loadMainBrainGalaxy,
  loadMainBrainLinks,
  locateNotes,
} from './main-brain-galaxy.ts';
export type {
  GalaxyBrain,
  GalaxyGroup,
  GalaxyNote,
} from './main-brain-galaxy.ts';
export { UnknownBrainError } from './search-store.ts';
export {
  PassageError,
  passageTokens,
  readSourcePassage,
} from './source-passage.ts';
export {
  addMemory,
  importMemorySource,
  ManualNoteInputError,
} from './memory.ts';
export { createLocalEmbedder, validateModelCachePath } from './embed.node.ts';
export { ImportFileVerificationError } from './open-file-path.ts';
export {
  AgentImportError,
  agentImportLimits,
  prepareAgentSource,
  submitAgentNotes,
} from './ingest.ts';

export {
  createImportProvider,
  createLlmProvider,
  describeProviderFailure,
  LlmProviderError,
} from './provider.ts';
export type {
  ChatMessage,
  GenerateRequest,
  GenerateResult,
  LlmProvider,
  LlmProviderAttempt,
  ProviderFailure,
  ImportProvider,
} from './provider.ts';
export { prepareSource, readSourceFile, SourceInputError } from './source.ts';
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
