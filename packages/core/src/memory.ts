import { readChunkMainBrains } from './main-brains.ts';
import { countNoteSentences } from './distil.ts';
import {
  addManualNote,
  ingestSource,
  type IngestInput,
  type IngestRuntime,
  type ManualNoteInput,
} from './ingest.ts';

export class ManualNoteInputError extends Error {}

export async function addMemory(
  input: ManualNoteInput,
  runtime: Pick<IngestRuntime, 'pool' | 'embed'>,
) {
  const sentences = countNoteSentences(input.text.trim());
  if (sentences < 1 || sentences > 3)
    throw new ManualNoteInputError('Write one idea in one to three sentences.');
  const { noteId, sourceId, chunkId, brainId } = await addManualNote(
    input,
    runtime,
  );
  const mainBrains = await readChunkMainBrains(runtime.pool, chunkId);
  return {
    note_id: noteId,
    source_id: sourceId,
    chunk_id: chunkId,
    brain_id: brainId,
    ...(mainBrains && { main_brain: mainBrains[0].name }),
  };
}

export async function importMemorySource(
  input: IngestInput,
  runtime: IngestRuntime,
) {
  const { sourceId, status, completedChunks, noteCount, reused } =
    await ingestSource(input, runtime);
  return {
    source_id: sourceId,
    status,
    completed_chunks: completedChunks,
    note_count: noteCount,
    reused,
  };
}
