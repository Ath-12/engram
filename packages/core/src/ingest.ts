import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import type { Pool } from 'pg';
import { readSourceFile } from './source.ts';
import {
  distilChunk,
  redistilOversizedNote,
  type DistillationInput,
} from './distil.ts';
import { embedDistilledNote, type Embedder } from './embed.ts';
import {
  type GenerateRequest,
  type ImportProvider,
  LlmProviderError,
} from './provider.ts';

import {
  claimNextChunk,
  checkpointChunk,
  findManualRequest,
  openSourceVersion,
  publishSource,
  readImportResult,
  releaseChunkClaim,
  renewChunkClaim,
  storeManualRequest,
  withTransaction,
  type ChunkClaim,
  type ChunkOutput,
} from './ingest-store.ts';

export interface IngestInput {
  sourceKey: string;
  relativePath: string;
  importRoot: string;
}
export interface IngestRuntime {
  pool: Pool;
  embed: Embedder;
  createProvider: () => ImportProvider;
}
export class IngestError extends Error {
  constructor(
    readonly sourceId: string,
    readonly retryable: boolean,
    message: string,
  ) {
    super(message);
  }
}

export async function resolveImportPath(root: string, path: string) {
  if (!root.trim() || !path.trim() || isAbsolute(path))
    throw new Error('A relative import path and configured root are required.');
  const [base, file] = await Promise.all([
    realpath(root),
    realpath(resolve(root, path)),
  ]).catch(() => {
    throw new Error('Import path unavailable.');
  });
  const inside = relative(base, file);
  if (
    !inside ||
    inside === '..' ||
    inside.startsWith('..' + sep) ||
    isAbsolute(inside)
  )
    throw new Error('File is outside the import directory.');
  return file;
}

async function withClaimRenewal<T>(
  pool: Pool,
  claim: ChunkClaim,
  work: (check: () => void) => Promise<T>,
) {
  let lost = false;
  let renewing: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!renewing)
      renewing = renewChunkClaim(pool, claim)
        .then(
          (ok) => {
            if (!ok) lost = true;
          },
          () => {
            lost = true;
          },
        )
        .finally(() => {
          renewing = undefined;
        });
  }, 30_000);
  timer.unref();
  const check = () => {
    if (lost) throw new Error('Chunk claim lost.');
  };
  try {
    const result = await work(check);
    check();
    return result;
  } finally {
    clearInterval(timer);
    await renewing;
  }
}

async function processClaimedChunk(
  input: DistillationInput,
  provider: ImportProvider,
  embed: Embedder,
  check: () => void,
): Promise<ChunkOutput> {
  const guardedProvider = {
    generate<T>(request: GenerateRequest<T>) {
      check();
      return provider.generate(request);
    },
  };
  const result = await distilChunk(input, guardedProvider);
  const output: ChunkOutput = { notes: [], flags: [] };
  if (result.review) {
    for (const entry of result.review.droppedNotes)
      output.flags.push({
        reason: entry.reason,
        details: { index: entry.index },
      });
    if (!result.review.droppedNotes.length)
      output.flags.push({ reason: result.review.reason, details: {} });
  }
  if (result.status === 'complete') {
    output.provider = result.provider;
    output.model = result.model;
    for (const note of result.notes) {
      check();
      const embedded = await embedDistilledNote(
        note,
        embed,
        (original, limit) =>
          redistilOversizedNote(input, guardedProvider, original, limit),
      );
      if (embedded.status === 'complete') {
        const { startByte, endByte } = embedded.note.citation.locator;
        output.notes.push({
          text: embedded.note.text,
          promptVersion: embedded.note.promptVersion,
          startByte,
          endByte,
          vector: embedded.vector,
        });
      } else
        output.flags.push({
          reason: embedded.reason,
          details: {
            startByte: note.citation.locator.startByte,
            endByte: note.citation.locator.endByte,
            ...(embedded.reason === 'embedding_too_long' && {
              wordPieces: embedded.wordPieces,
              limit: embedded.limit,
            }),
          },
        });
    }
  }
  return output;
}

export async function ingestSource(
  input: IngestInput,
  { pool, embed, createProvider }: IngestRuntime,
) {
  if (input.sourceKey.startsWith('manual:'))
    throw new Error('Reserved manual source key.');
  const path = await resolveImportPath(input.importRoot, input.relativePath);
  const source = await readSourceFile(input.sourceKey, path).catch(
    (error: unknown) => {
      if (error instanceof Error && 'code' in error)
        throw new Error('Cannot read the selected file.');
      throw error;
    },
  );
  const { id, label } = await withTransaction(pool, (db) =>
    openSourceVersion(db, source, basename(input.relativePath)),
  );
  let provider: ImportProvider | undefined;
  try {
    const initial = await readImportResult(pool, id);
    if (initial.status === 'complete')
      return { ...initial, reused: true, providerCalls: 0 };
    for (;;) {
      const claim = await claimNextChunk(pool, id);
      if (!claim) break;
      try {
        const chunk = source.chunks[claim.ordinal];
        if (!chunk || chunk.fingerprintSha256 !== claim.fingerprint)
          throw new Error('Chunk fingerprint mismatch.');
        const output = await withClaimRenewal(pool, claim, async (check) => {
          if (!provider) {
            provider = createProvider();
            await provider.warmLocalProviders();
          }
          return processClaimedChunk(
            { ...chunk, sourceId: id, sourceLabel: label, chunkId: claim.id },
            provider,
            embed,
            check,
          );
        });
        await checkpointChunk(pool, id, claim, output);
      } catch (error) {
        await releaseChunkClaim(pool, claim);
        throw error;
      }
    }
    return await withTransaction(pool, async (db) => {
      await publishSource(db, id);
      return {
        ...(await readImportResult(db, id)),
        reused: false,
        providerCalls: provider?.attempts ?? 0,
      };
    });
  } catch (error) {
    const providerError = error instanceof LlmProviderError;
    throw new IngestError(
      id,
      providerError ? error.resumable : true,
      providerError ? error.message : 'Ingest interrupted before publication.',
    );
  }
}

export interface ManualNoteInput {
  requestId: string;
  text: string;
  sourceLabel: string;
  locator?: string;
}
export async function addManualNote(
  input: ManualNoteInput,
  { pool, embed }: Pick<IngestRuntime, 'pool' | 'embed'>,
) {
  const { requestId, text, sourceLabel, locator } = input;
  if (!requestId.trim() || !text.trim() || !sourceLabel.trim())
    throw new Error('Request ID, note text, and author are required.');
  const payloadHash = createHash('sha256')
    .update(JSON.stringify([text, sourceLabel, locator ?? null]))
    .digest();
  const replay = await findManualRequest(pool, requestId, payloadHash);
  if (replay) return replay;
  const vector = await embed(text);
  return storeManualRequest(pool, input, payloadHash, vector);
}
