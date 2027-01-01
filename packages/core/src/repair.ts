import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { SourceChunk, SourceFormat } from './chunk.ts';
import { embeddingModel } from './embed.node.ts';
import type { Embedder } from './embed.ts';
import {
  ChunkClaimLostError,
  storeNoteWithEmbedding,
  withTransaction,
  type ChunkOutput,
  type StoredChunk,
} from './ingest-store.ts';
import {
  countNoteOutcome,
  emptyNoteOutcome,
  findStoredChunk,
  processClaimedChunk,
  resolveImportRoot,
  withClaimRenewal,
  type IngestRuntime,
} from './ingest.ts';
import {
  LlmProviderError,
  reachedLimit,
  type ImportProvider,
} from './provider.ts';
import { prepareSource } from './source.ts';

export class RepairMigrationMissingError extends Error {}
export class RepairSourceError extends Error {
  constructor(readonly matches: number) {
    super('The source ID must select one file that is waiting for repair.');
  }
}
class SourceWithdrawnError extends Error {}

// The dream cycle treats two notes this close as merge candidates.
export const nearRepeatCosine = 0.9;

interface ComparableNote {
  text: string;
  vector: number[] | null;
}

function normaliseClaim(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/[.!?]+$/u, '');
}

// Vectors barely notice a changed number or an added "not", so compare those.
function claimDetails(text: string) {
  const plain = text.toLowerCase().replaceAll('’', "'").replaceAll('−', '-');
  const numbers =
    plain.match(/(?<![\p{L}\p{N}])-?\p{N}(?:[\p{N}.,:/]*\p{N})?/gu) ?? [];
  const negations =
    plain.match(
      /\b(?:no|not|never|none|neither|nor|without|cannot)\b|n't\b/gu,
    ) ?? [];
  return [[...new Set(numbers)].sort().join(' '), negations.length].join('|');
}

export function isRepeat(
  candidate: { text: string; vector: number[] },
  saved: readonly ComparableNote[],
) {
  const text = normaliseClaim(candidate.text);
  return saved.some((note) => {
    if (normaliseClaim(note.text) === text) return true;
    if (!note.vector) return false;
    // Stored vectors have unit length, so the dot product is the cosine.
    const cosine = note.vector.reduce(
      (sum, value, i) => sum + value * candidate.vector[i],
      0,
    );
    return (
      cosine >= nearRepeatCosine &&
      claimDetails(note.text) === claimDetails(candidate.text)
    );
  });
}

interface RepairChunk extends StoredChunk {
  sourceId: string;
  sourceLabel: string;
  fileHash: string;
}

async function listRepairChunks(pool: Pool): Promise<RepairChunk[]> {
  try {
    const { rows } = await pool.query<RepairChunk>(
      `SELECT c.id, c.ordinal, encode(c.fingerprint_sha256,'hex') AS fingerprint,
        c.start_byte::text AS "startByte", c.end_byte::text AS "endByte",
        s.id AS "sourceId", s.display_label AS "sourceLabel",
        encode(s.content_sha256,'hex') AS "fileHash"
      FROM engram.repairable_chunks q JOIN engram.chunks c ON c.id=q.chunk_id
      JOIN engram.sources s ON s.id=c.source_id
      LEFT JOIN engram.chunk_repairs r ON r.chunk_id=c.id
      -- Chunks that stopped an earlier run go last, so they cannot block others.
      ORDER BY r.chunk_id IS NOT NULL, s.published_at, s.id, c.ordinal`,
    );
    return rows;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === '42P01')
      throw new RepairMigrationMissingError();
    throw error;
  }
}

// Finds each original by its exact content, wherever it now sits in the folder.
export async function findOriginals(root: string, hashes: ReadonlySet<string>) {
  const found = new Map<string, Map<SourceFormat, Buffer>>();
  const folders = [root];
  for (let folder = folders.pop(); folder; folder = folders.pop()) {
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      () => [],
    );
    for (const entry of entries) {
      const path = join(folder, entry.name);
      // Links report neither type, so the scan never leaves the import folder.
      if (entry.isDirectory()) folders.push(path);
      const extension = /\.(md|txt)$/iu.exec(entry.name)?.[1].toLowerCase();
      if (!entry.isFile() || !extension) continue;
      const bytes = await readFile(path).catch(() => undefined);
      if (!bytes) continue;
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (!hashes.has(hash)) continue;
      const copies = found.get(hash) ?? new Map<SourceFormat, Buffer>();
      copies.set(extension === 'md' ? 'markdown' : 'text', bytes);
      found.set(hash, copies);
    }
  }
  return found;
}

export interface RepairSource {
  id: string;
  label: string;
  chunks: number;
  // The original is missing or changed, so these chunks cannot be repaired.
  missing: boolean;
}

export interface RepairPlan {
  files: number;
  chunks: number;
  missingFiles: number;
  missingChunks: number;
  sources: RepairSource[];
}

interface ReadyChunk {
  row: RepairChunk;
  chunk: SourceChunk;
}

function selectSource(rows: RepairChunk[], prefix: string) {
  const matches = new Set(
    rows.map(({ sourceId }) => sourceId).filter((id) => id.startsWith(prefix)),
  );
  if (matches.size !== 1) throw new RepairSourceError(matches.size);
  return rows.filter(({ sourceId }) => matches.has(sourceId));
}

async function planRepairs(
  pool: Pool,
  importRoot: string,
  sourcePrefix?: string,
) {
  const waiting = await listRepairChunks(pool);
  const rows =
    sourcePrefix === undefined ? waiting : selectSource(waiting, sourcePrefix);
  const root = await resolveImportRoot(importRoot);
  const originals = rows.length
    ? await findOriginals(root, new Set(rows.map(({ fileHash }) => fileHash)))
    : new Map<string, Map<SourceFormat, Buffer>>();
  const sources = new Map<string, RepairChunk[]>();
  for (const row of rows)
    sources.set(row.sourceId, [...(sources.get(row.sourceId) ?? []), row]);
  const found = new Map<string, SourceChunk>();
  const planned: RepairSource[] = [];
  for (const [id, sourceRows] of sources) {
    const copies = originals.get(sourceRows[0].fileHash) ?? [];
    const match = [...copies]
      .map(([format, bytes]) => prepareSource('repair', format, bytes))
      .map((source) => sourceRows.map((row) => findStoredChunk(source, row)))
      .find((chunks) => chunks.every(Boolean));
    planned.push({
      id,
      label: sourceRows[0].sourceLabel,
      chunks: sourceRows.length,
      missing: !match,
    });
    match?.forEach((chunk, i) => found.set(sourceRows[i].id, chunk!));
  }
  const ready = rows.flatMap((row): ReadyChunk[] => {
    const chunk = found.get(row.id);
    return chunk ? [{ row, chunk }] : [];
  });
  const missingFiles = planned.filter(({ missing }) => missing).length;
  const plan: RepairPlan = {
    files: sources.size - missingFiles,
    chunks: ready.length,
    missingFiles,
    missingChunks: rows.length - ready.length,
    sources: planned,
  };
  return { plan, ready };
}

export async function checkRepairs(
  { importRoot }: { importRoot: string },
  { pool }: { pool: Pool },
) {
  return (await planRepairs(pool, importRoot)).plan;
}

interface RepairClaim {
  chunkId: string;
  token: string;
}

async function claimRepair(pool: Pool, chunkId: string) {
  const { rows } = await pool.query<RepairClaim>(
    `INSERT INTO engram.chunk_repairs AS r (chunk_id,claim_token,claim_expires_at)
    SELECT chunk_id,gen_random_uuid(),clock_timestamp()+interval '5 minutes'
    FROM engram.repairable_chunks WHERE chunk_id=$1
    ON CONFLICT (chunk_id) DO UPDATE
      SET claim_token=excluded.claim_token,claim_expires_at=excluded.claim_expires_at
      WHERE r.completed_at IS NULL
        AND (r.claim_token IS NULL OR r.claim_expires_at<=clock_timestamp())
    RETURNING r.chunk_id AS "chunkId",r.claim_token AS token`,
    [chunkId],
  );
  return rows[0];
}

async function lockRepairClaim(db: PoolClient, claim: RepairClaim) {
  // Lock first. The expiry check must run after any wait for the row.
  await db.query(
    'SELECT 1 FROM engram.chunk_repairs WHERE chunk_id=$1 FOR UPDATE',
    [claim.chunkId],
  );
  const { rowCount } = await db.query(
    `UPDATE engram.chunk_repairs SET claim_expires_at=clock_timestamp()+interval '5 minutes'
    WHERE chunk_id=$1 AND claim_token=$2 AND claim_expires_at>clock_timestamp()`,
    [claim.chunkId, claim.token],
  );
  return rowCount === 1;
}

async function releaseRepairClaim(pool: Pool, claim: RepairClaim) {
  await pool.query(
    `UPDATE engram.chunk_repairs SET claim_token=NULL,claim_expires_at=NULL
    WHERE chunk_id=$1 AND claim_token=$2`,
    [claim.chunkId, claim.token],
  );
}

async function readSavedNotes(pool: Pool, chunkId: string) {
  // Merged notes repeat the wording of an original that is also listed.
  const { rows } = await pool.query<{ text: string }>(
    `SELECT DISTINCT n.text FROM engram.note_provenance p
    JOIN engram.memory_notes n ON n.id=p.note_id
    WHERE p.chunk_id=$1 AND n.creation_method<>'merged' ORDER BY 1`,
    [chunkId],
  );
  return rows.map(({ text }) => text);
}

async function saveRepair(
  pool: Pool,
  claim: RepairClaim,
  sourceId: string,
  output: ChunkOutput,
) {
  return withTransaction(pool, async (db) => {
    if (!(await lockRepairClaim(db, claim)))
      throw new ChunkClaimLostError('Repair claim expired.');
    // Retirement takes the same lock, so either it or this save goes first.
    const source = await db.query(
      `SELECT 1 FROM engram.sources WHERE id=$1 AND ingest_state='published'
      FOR NO KEY UPDATE`,
      [sourceId],
    );
    const retired = await db.query(
      'SELECT 1 FROM engram.source_retirements WHERE source_id=$1',
      [sourceId],
    );
    if (!source.rowCount || retired.rowCount) throw new SourceWithdrawnError();

    // Neighbouring chunks can overlap, so also compare exact repeats there.
    const { rows } = await db.query<{
      text: string;
      sameChunk: boolean;
      start: string;
      end: string;
      vector: string | null;
    }>(
      `SELECT n.text,c.id=t.id AS "sameChunk",p.span_start_byte::text AS start,
        p.span_end_byte::text AS "end",e.embedding::text AS vector
      FROM engram.chunks t
      JOIN engram.chunks c ON c.source_id=t.source_id AND abs(c.ordinal-t.ordinal)<=1
      JOIN engram.note_provenance p ON p.chunk_id=c.id
      JOIN engram.memory_notes n ON n.id=p.note_id AND n.creation_method<>'merged'
      LEFT JOIN engram.embeddings e ON e.note_id=n.id AND e.is_active
        AND (e.model_id,e.model_revision,e.pooling)=($2,$3,$4)
      WHERE t.id=$1`,
      [
        claim.chunkId,
        embeddingModel.id,
        embeddingModel.revision,
        embeddingModel.pooling,
      ],
    );
    const saved: ComparableNote[] = rows
      .filter(({ sameChunk }) => sameChunk)
      .map(({ text, vector }) => ({
        text,
        vector: vector === null ? null : (JSON.parse(vector) as number[]),
      }));
    const notes = output.notes.filter((note) => {
      const overlaps = rows.some(
        ({ text, start, end }) =>
          text === note.text &&
          start === String(note.startByte) &&
          end === String(note.endByte),
      );
      if (overlaps || isRepeat(note, saved)) return false;
      saved.push(note);
      return true;
    });
    for (const note of notes) {
      const noteId = await storeNoteWithEmbedding(
        db,
        sourceId,
        claim.chunkId,
        note,
        'distilled',
      );
      await db.query(
        `INSERT INTO engram.note_brain_memberships(note_id,brain_id)
        SELECT $1,id FROM engram.brains WHERE name='Inbox'`,
        [noteId],
      );
    }
    const flags = output.flags.filter(({ reason }) => reason !== 'duplicate');
    const usable = flags.every(({ reason }) => reason !== 'invalid_output');
    await db.query(
      `UPDATE engram.chunk_repairs SET claim_token=NULL,claim_expires_at=NULL,
        completed_at=clock_timestamp(),added_notes=$2,dropped_notes=$3,
        usable_answer=$4,provider=$5,model=$6 WHERE chunk_id=$1`,
      [
        claim.chunkId,
        notes.length,
        usable ? flags.length : 0,
        usable,
        output.provider,
        output.model,
      ],
    );
    if (notes.length)
      await db.query(
        'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
      );
    return {
      added: { ...output, notes, flags },
      repeated:
        output.notes.length -
        notes.length +
        (output.flags.length - flags.length),
    };
  });
}

// A bad answer must not finish a chunk that a limited provider could still
// answer later.
function stopAtLimit(provider: ImportProvider): ImportProvider {
  return {
    destinations: provider.destinations,
    get attempts() {
      return provider.attempts;
    },
    warmLocalProviders: () => provider.warmLocalProviders(),
    async generate(request) {
      try {
        return await provider.generate(request);
      } catch (error) {
        if (
          error instanceof LlmProviderError &&
          error.invalidResponse &&
          reachedLimit(error)
        )
          throw new LlmProviderError(
            error.code,
            error.message,
            false,
            error.failures,
          );
        throw error;
      }
    },
  };
}

export interface RepairInput {
  importRoot: string;
  maxChunks: number;
  // The start of one source ID. Without it, every waiting file is repaired.
  sourcePrefix?: string;
}

export interface RepairResult {
  finishedChunks: number;
  chunksLeft: number;
  missingFiles: number;
  missingChunks: number;
  skippedChunks: number;
  addedNotes: number;
  repeatedNotes: number;
  droppedNotes: Record<string, number>;
  unusableAnswers: number;
  providerCalls: number;
  stopped?: LlmProviderError;
}

export async function repairNotes(
  { importRoot, maxChunks, sourcePrefix }: RepairInput,
  { pool, embed, createProvider }: IngestRuntime & { embed: Embedder },
): Promise<RepairResult> {
  const { plan, ready } = await planRepairs(pool, importRoot, sourcePrefix);
  const outcome = emptyNoteOutcome();
  let provider: ImportProvider | undefined;
  let stopped: LlmProviderError | undefined;
  let finishedChunks = 0;
  let skippedChunks = 0;
  let repeatedNotes = 0;
  for (const { row, chunk } of ready) {
    if (finishedChunks >= maxChunks) break;
    const claim = await claimRepair(pool, row.id);
    if (!claim) {
      skippedChunks++;
      continue;
    }
    try {
      const output = await withClaimRenewal(
        () => withTransaction(pool, (db) => lockRepairClaim(db, claim)),
        async (check) => {
          if (!provider) {
            provider = stopAtLimit(createProvider());
            await provider.warmLocalProviders();
          }
          const { sourceId, sourceLabel, id: chunkId } = row;
          return processClaimedChunk(
            { ...chunk, sourceId, sourceLabel, chunkId },
            provider,
            embed,
            check,
            await readSavedNotes(pool, chunkId),
          );
        },
      );
      const saved = await saveRepair(pool, claim, row.sourceId, output);
      finishedChunks++;
      repeatedNotes += saved.repeated;
      countNoteOutcome(outcome, saved.added);
    } catch (error) {
      // If this cleanup fails, the claim expires on its own.
      await releaseRepairClaim(pool, claim).catch(() => {});
      if (error instanceof LlmProviderError) {
        stopped = error;
        break;
      }
      if (
        !(error instanceof ChunkClaimLostError) &&
        !(error instanceof SourceWithdrawnError)
      )
        throw error;
      skippedChunks++;
    }
  }
  const available = new Set(ready.map(({ row }) => row.id));
  const remaining = await listRepairChunks(pool);
  return {
    finishedChunks,
    chunksLeft: remaining.filter(({ id }) => available.has(id)).length,
    missingFiles: plan.missingFiles,
    missingChunks: plan.missingChunks,
    skippedChunks,
    addedNotes: outcome.keptNotes,
    repeatedNotes,
    droppedNotes: outcome.droppedNotes,
    unusableAnswers: outcome.unusableAnswers,
    providerCalls: provider?.attempts ?? 0,
    ...(stopped && { stopped }),
  };
}
