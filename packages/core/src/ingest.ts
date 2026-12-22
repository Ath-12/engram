import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import type { Pool } from 'pg';
import {
  SourceLifecycleError,
  validateRetirement,
} from './source-lifecycle.ts';
import { prepareSource, sourceFormat } from './source.ts';
import { openedFilePath } from './open-file-path.ts';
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
  CorrectionEmbeddingMismatchError,
  EmptyCorrectionError,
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
  type CorrectionIntent,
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
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const importInputMessages = {
  arguments: 'Usage: pnpm ingest --source-key <key> <relative-path>.',
  root: 'Set ENGRAM_IMPORT_ROOT to an accessible import directory.',
  missing: 'The selected import file does not exist.',
  outside:
    'The selected file is outside ENGRAM_IMPORT_ROOT. Use a relative path inside it.',
  regular: 'Select a regular import file.',
  unreadable: 'Cannot read or verify the selected import file.',
  reserved: 'Source keys beginning with manual: are reserved.',
} as const;

export class ImportInputError extends Error {
  constructor(problem: keyof typeof importInputMessages) {
    super(importInputMessages[problem]);
  }
}

function importFileError(error: unknown): ImportInputError {
  const code =
    error instanceof Error && 'code' in error ? error.code : undefined;
  return new ImportInputError(
    code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable',
  );
}

async function resolveImportRoot(root: string) {
  if (!root.trim()) throw new ImportInputError('root');
  const base = await realpath(root).catch(() => {
    throw new ImportInputError('root');
  });
  const rootStats = await stat(base).catch(() => {
    throw new ImportInputError('root');
  });
  if (!rootStats.isDirectory()) throw new ImportInputError('root');
  return base;
}

export async function resolveImportPath(root: string, path: string) {
  return resolveImportTarget(await resolveImportRoot(root), path);
}

async function resolveImportTarget(base: string, path: string) {
  if (!path.trim()) throw new ImportInputError('arguments');
  if (isAbsolute(path)) throw new ImportInputError('outside');
  const target = resolve(base, path);
  if (target === base) throw new ImportInputError('regular');
  assertInsideImportRoot(base, target);
  const file = await realpath(target).catch((error: unknown) => {
    throw importFileError(error);
  });
  if (file === base) throw new ImportInputError('regular');
  assertInsideImportRoot(base, file);
  return file;
}

function assertInsideImportRoot(base: string, file: string) {
  const inside = relative(base, file);
  const prefix = base.endsWith(sep) ? base : base + sep;
  if (
    !inside ||
    inside === '..' ||
    inside.startsWith('..' + sep) ||
    isAbsolute(inside) ||
    !file.startsWith(prefix)
  )
    throw new ImportInputError('outside');
}

export async function readImportSource(input: IngestInput) {
  const root = await resolveImportRoot(input.importRoot);
  const path = await resolveImportTarget(root, input.relativePath);
  try {
    if (!(await stat(path)).isFile()) throw new ImportInputError('regular');
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NONBLOCK ?? 0),
    );
    try {
      if (!(await file.stat()).isFile()) throw new ImportInputError('regular');
      const openedPath = await openedFilePath(file.fd);
      assertInsideImportRoot(root, openedPath);
      const source = prepareSource(
        input.sourceKey,
        sourceFormat(openedPath),
        await file.readFile(),
      );
      const importRelativePaths = [
        ...new Set(
          [resolve(root, input.relativePath), openedPath].map((filePath) =>
            relative(root, filePath).split(sep).join('/'),
          ),
        ),
      ];
      return { ...source, importRelativePaths };
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error) throw importFileError(error);
    throw error;
  }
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

export function ingestSource(input: IngestInput, runtime: IngestRuntime) {
  return runSourceImport(input, runtime);
}

export type CorrectSourceInput = IngestInput & CorrectionIntent;

export async function correctSource(
  input: CorrectSourceInput,
  runtime: IngestRuntime,
) {
  validateRetirement({
    sourceId: input.previousSourceId,
    reason: input.reason,
  });
  const result = await runSourceImport(input, runtime, {
    previousSourceId: input.previousSourceId.toLowerCase(),
    reason: input.reason,
  });
  if (result.status === 'processing') return { ...result, retiredAt: null };
  const retirement = await runtime.pool.query<{ retired_at: Date }>(
    'SELECT retired_at FROM engram.source_retirements WHERE source_id=$1',
    [input.previousSourceId],
  );
  return { ...result, retiredAt: retirement.rows[0].retired_at };
}

async function runSourceImport(
  input: IngestInput,
  { pool, embed, createProvider }: IngestRuntime,
  correction?: CorrectionIntent,
) {
  if (input.sourceKey.startsWith('manual:'))
    throw new ImportInputError('reserved');
  const source = await readImportSource(input);
  const { id, label } = await withTransaction(pool, (db) =>
    openSourceVersion(
      db,
      source,
      basename(input.relativePath),
      source.importRelativePaths,
      correction,
    ),
  );
  let provider: ImportProvider | undefined;
  let flaggedChunks = 0;
  try {
    const initial = await readImportResult(pool, id);
    if (initial.status === 'complete')
      return { ...initial, reused: true, providerCalls: 0, flaggedChunks };
    for (;;) {
      const claim = await claimNextChunk(pool, id);
      if (!claim) break;
      try {
        const chunk = source.chunks[claim.ordinal];
        if (!chunk || chunk.fingerprintSha256 !== claim.fingerprint)
          throw new IngestError(
            id,
            false,
            'Saved chunks differ from the current input. Restore the original file and chunking version before retrying.',
          );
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
        const retry =
          !!correction && output.notes.length === 0 && output.flags.length > 0;
        await checkpointChunk(pool, id, claim, output, retry);
        if (output.flags.length > 0) flaggedChunks++;
        if (retry)
          throw new IngestError(
            id,
            true,
            'The replacement chunk requires another distillation attempt.',
          );
      } catch (error) {
        // Leave the lease to expire if cleanup fails. Keep the failure that caused the interruption.
        await releaseChunkClaim(pool, claim).catch(() => {});
        throw error;
      }
    }
    return await withTransaction(pool, async (db) => {
      await publishSource(db, id);
      return {
        ...(await readImportResult(db, id)),
        reused: false,
        providerCalls: provider?.attempts ?? 0,
        flaggedChunks,
      };
    });
  } catch (error) {
    if (error instanceof IngestError || error instanceof SourceLifecycleError)
      throw error;
    if (error instanceof EmptyCorrectionError)
      throw new IngestError(id, false, error.message, { cause: error });
    if (error instanceof CorrectionEmbeddingMismatchError)
      throw new IngestError(id, true, error.message, { cause: error });
    const providerError = error instanceof LlmProviderError;
    throw new IngestError(
      id,
      providerError ? error.resumable : true,
      providerError ? error.message : 'Ingest interrupted before publication.',
      { cause: error },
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
