import { createHash, randomUUID } from 'node:crypto';
import { countTokens, tokenizerName } from './tokenizer.ts';
import type { ManualNoteInput } from './ingest.ts';
import pg, { type Pool, type PoolClient } from 'pg';
import type { PreparedSource } from './source.ts';
import { embeddingModel } from './embed.node.ts';
import {
  recordSourceRetirement,
  SourceLifecycleError,
} from './source-lifecycle.ts';

export interface CorrectionIntent {
  previousSourceId: string;
  reason: string;
}

export class EmptyCorrectionError extends Error {}
export class CorrectionEmbeddingMismatchError extends Error {}
export class ChunkClaimLostError extends Error {}

export function createIngestPool(
  env: Record<string, string | undefined> = process.env,
) {
  if (!env.DATABASE_URL?.trim()) throw new Error('DATABASE_URL is required.');
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
  // Without a listener, a dropped idle connection crashes with raw driver text.
  // The pool replaces that connection, and a failing query still rejects.
  pool.on('error', () => {});
  return pool;
}

export async function withTransaction<T>(
  pool: Pool,
  work: (db: PoolClient) => Promise<T>,
) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await db.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    db.release(discard);
  }
}

export async function openSourceVersion(
  db: PoolClient,
  source: PreparedSource,
  label: string,
  importRelativePaths: string[],
  correction?: CorrectionIntent,
) {
  const args = [source.sourceKey, Buffer.from(source.contentSha256, 'hex')];
  if (correction) {
    const predecessor = await db.query(
      `SELECT 1 FROM engram.sources WHERE id=$3 AND source_key=$1
        AND content_sha256 <> $2 AND ingest_state='published'`,
      [...args, correction.previousSourceId],
    );
    if (!predecessor.rowCount)
      throw new SourceLifecycleError(
        'Select a published predecessor with the same key and different content.',
      );
  }
  const created = await db.query<{ id: string }>(
    `
    INSERT INTO engram.sources(source_key,content_sha256,display_label,original_token_count,tokenizer,ingest_state,previous_source_id,correction_reason)
    VALUES ($1,$2,$3,$4,$5,'processing',$6,$7) ON CONFLICT (source_key,content_sha256) DO NOTHING RETURNING id`,
    [
      ...args,
      label,
      source.originalTokenCount,
      source.tokenizer,
      correction?.previousSourceId,
      correction?.reason,
    ],
  );
  if (!created.rowCount) {
    const existing = await db.query<{
      id: string;
      display_label: string;
      previous_source_id: string | null;
      correction_reason: string | null;
      ingest_state: string;
      predecessor_retired: boolean;
    }>(
      `
      SELECT s.id,s.display_label,s.previous_source_id,s.correction_reason,s.ingest_state,
        EXISTS (SELECT FROM engram.source_retirements r WHERE r.source_id=s.previous_source_id) AS predecessor_retired
      FROM engram.sources s WHERE s.source_key=$1 AND s.content_sha256=$2`,
      args,
    );
    const row = existing.rows[0];
    if (
      correction
        ? row.previous_source_id !== correction.previousSourceId ||
          row.correction_reason !== correction.reason
        : row.correction_reason !== null && row.ingest_state !== 'published'
    )
      throw new SourceLifecycleError(
        'Source version belongs to a different import operation.',
      );
    if (
      correction &&
      row.ingest_state !== 'published' &&
      row.predecessor_retired
    )
      throw new SourceLifecycleError('The predecessor is already retired.');
    return { id: row.id, label: row.display_label };
  }
  if (correction) await requireActivePredecessor(db, correction);
  const id = created.rows[0].id;
  await db.query(
    'INSERT INTO engram.source_import_paths(source_id,paths) VALUES ($1,$2)',
    [id, importRelativePaths],
  );
  for (const chunk of source.chunks) {
    const { startByte, endByte, heading, timestamp } = chunk.locator;
    await db.query(
      `INSERT INTO engram.chunks(source_id,ordinal,start_byte,end_byte,heading,start_ms,end_ms,token_count,fingerprint_sha256)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        chunk.ordinal,
        startByte,
        endByte,
        heading,
        timestamp?.startMs,
        timestamp?.endMs,
        chunk.tokenCount,
        Buffer.from(chunk.fingerprintSha256, 'hex'),
      ],
    );
  }
  return { id, label };
}

export interface ChunkClaim {
  id: string;
  ordinal: number;
  token: string;
  fingerprint: string;
}

async function requireActivePredecessor(
  db: PoolClient,
  correction: CorrectionIntent,
) {
  const retired = await db.query(
    'SELECT 1 FROM engram.source_retirements WHERE source_id=$1',
    [correction.previousSourceId],
  );
  if (retired.rowCount)
    throw new SourceLifecycleError('The predecessor is already retired.');
}

export interface StoredChunk {
  id: string;
  ordinal: number;
  fingerprint: string;
  startByte: string;
  endByte: string;
}

export async function previewChunks(pool: Pool, sourceId: string) {
  const { rows } = await pool.query<StoredChunk & { busy: boolean }>(
    `SELECT id, ordinal, encode(fingerprint_sha256,'hex') AS fingerprint,
      start_byte::text AS "startByte", end_byte::text AS "endByte",
      COALESCE(claim_expires_at>clock_timestamp(),false) AS busy
    FROM engram.chunks WHERE source_id=$1 AND processing_state <> 'complete'
    ORDER BY ordinal LIMIT 3`,
    [sourceId],
  );
  return rows;
}

export async function findAgentImportChunk(
  pool: Pool,
  sourceId: string,
  chunkId: string,
) {
  const { rows } = await pool.query<
    StoredChunk & {
      sourceKey: string;
      sourceFingerprint: string;
      label: string;
      complete: boolean;
    }
  >(
    `SELECT c.id, c.ordinal, encode(c.fingerprint_sha256,'hex') AS fingerprint,
      c.start_byte::text AS "startByte", c.end_byte::text AS "endByte",
      s.source_key AS "sourceKey", encode(s.content_sha256,'hex') AS "sourceFingerprint",
      s.display_label AS label, c.processing_state='complete' AS complete
    FROM engram.sources s JOIN engram.chunks c ON c.source_id=s.id
    WHERE s.id=$1 AND c.id=$2 AND s.correction_reason IS NULL
      AND s.source_key NOT LIKE 'manual:%'`,
    [sourceId, chunkId],
  );
  return rows[0];
}

export async function claimNextChunk(
  pool: Pool,
  sourceId: string,
  expectedChunkId?: string,
) {
  // Every caller targets the same earliest unfinished chunk, even when it is busy.
  const result = await pool.query<ChunkClaim>(
    `UPDATE engram.chunks
    SET claim_token=gen_random_uuid(), claim_expires_at=clock_timestamp()+interval '5 minutes', processing_state='processing'
    WHERE id=(SELECT id FROM engram.chunks WHERE source_id=$1 AND processing_state <> 'complete' ORDER BY ordinal LIMIT 1)
    AND ($2::uuid IS NULL OR id=$2)
    AND processing_state <> 'complete' AND (claim_token IS NULL OR claim_expires_at <= clock_timestamp())
    RETURNING id,ordinal, claim_token AS token, encode(fingerprint_sha256,'hex') AS fingerprint`,
    [sourceId, expectedChunkId],
  );
  return result.rows[0];
}

export async function renewChunkClaim(pool: Pool, claim: ChunkClaim) {
  return withTransaction(pool, async (db) => {
    await lockChunkClaim(db, claim);
    const result = await db.query(
      `UPDATE engram.chunks SET claim_expires_at=clock_timestamp()+interval '5 minutes'
      WHERE id=$1 AND claim_token=$2 AND claim_expires_at > clock_timestamp()`,
      [claim.id, claim.token],
    );
    return result.rowCount === 1;
  });
}

async function lockChunkClaim(db: PoolClient, claim: ChunkClaim) {
  // A predicate evaluated by an UPDATE before it waits for a row lock can be stale.
  await db.query(
    'SELECT id FROM engram.chunks WHERE id=$1 AND claim_token=$2 FOR UPDATE',
    [claim.id, claim.token],
  );
}
export async function releaseChunkClaim(pool: Pool, claim: ChunkClaim) {
  await pool.query(
    `UPDATE engram.chunks SET processing_state='pending', claim_token=NULL,claim_expires_at=NULL
    WHERE id=$1 AND claim_token=$2`,
    [claim.id, claim.token],
  );
}

export interface EmbeddedNote {
  text: string;
  startByte: number;
  endByte: number;
  vector: number[];
  promptVersion?: string;
  /** Null means Unsorted on purpose. Leave it out when nobody chose. */
  mainBrainId?: string | null;
}
export interface ReviewFlag {
  reason: string;
  details: object;
}
export interface ChunkOutput {
  notes: EmbeddedNote[];
  flags: ReviewFlag[];
  provider?: string;
  model?: string;
}

export async function storeNoteWithEmbedding(
  db: PoolClient,
  sourceId: string,
  chunkId: string,
  note: EmbeddedNote,
  method: 'manual' | 'distilled',
) {
  const {
    rows: [{ id }],
  } = await db.query<{ id: string }>(
    `INSERT INTO engram.memory_notes(text,creation_method,prompt_revision)
    VALUES ($1,$2,$3) RETURNING id`,
    [note.text, method, note.promptVersion],
  );
  await db.query(
    `INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte) VALUES ($1,$2,$3,$4,$5)`,
    [id, sourceId, chunkId, note.startByte, note.endByte],
  );
  await db.query(
    `INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding) VALUES ($1,$2,$3,$4,$5)`,
    [
      id,
      embeddingModel.id,
      embeddingModel.revision,
      embeddingModel.pooling,
      JSON.stringify(note.vector),
    ],
  );
  return id;
}

/** Saves the choice that came with a new note. An earlier choice stays. */
async function saveAgentChoice(
  db: PoolClient,
  noteId: string,
  mainBrainId: string | null | undefined,
) {
  if (mainBrainId === undefined) return;
  await db.query(
    `INSERT INTO engram.main_brain_choices(note_id,main_brain_id,chosen_by)
    SELECT $1,$2,'agent' WHERE NOT EXISTS (
      SELECT FROM engram.main_brain_choices WHERE note_id=$1
    )`,
    [noteId, mainBrainId],
  );
}

export async function checkpointChunk(
  pool: Pool,
  sourceId: string,
  claim: ChunkClaim,
  output: ChunkOutput,
  retry = false,
) {
  await withTransaction(pool, async (db) => {
    await lockChunkClaim(db, claim);
    const fenced = await db.query(
      `UPDATE engram.chunks SET processing_state=$4,provider=$5,model=$6,claim_token=NULL,claim_expires_at=NULL
      WHERE id=$1 AND source_id=$2 AND claim_token=$3 AND claim_expires_at>clock_timestamp()`,
      [
        claim.id,
        sourceId,
        claim.token,
        retry ? 'pending' : 'complete',
        retry ? null : output.provider,
        retry ? null : output.model,
      ],
    );
    if (!fenced.rowCount) throw new ChunkClaimLostError('Chunk claim expired.');
    // Forced splits can quote the same source bytes twice. Claims are
    // checkpointed in order, so the previous chunk is already committed.
    const previous =
      claim.ordinal && output.notes.length
        ? (
            await db.query<{
              note_id: string;
              text: string;
              start: string;
              end: string;
            }>(
              `
      SELECT p.note_id,n.text,p.span_start_byte::text AS start,p.span_end_byte::text AS "end"
      FROM engram.chunks c JOIN engram.note_provenance p ON p.chunk_id=c.id
      JOIN engram.memory_notes n ON n.id=p.note_id
      WHERE c.source_id=$1 AND c.ordinal=$2 AND n.creation_method='distilled'`,
              [sourceId, claim.ordinal - 1],
            )
          ).rows
        : [];
    for (const note of output.notes) {
      const same = previous.find(
        (p) =>
          p.text === note.text &&
          p.start === String(note.startByte) &&
          p.end === String(note.endByte),
      );
      if (same) {
        await db.query(
          `INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte) VALUES ($1,$2,$3,$4,$5)`,
          [same.note_id, sourceId, claim.id, note.startByte, note.endByte],
        );
        await saveAgentChoice(db, same.note_id, note.mainBrainId);
      } else {
        const noteId = await storeNoteWithEmbedding(
          db,
          sourceId,
          claim.id,
          note,
          'distilled',
        );
        await saveAgentChoice(db, noteId, note.mainBrainId);
      }
    }
    for (const flag of output.flags)
      await db.query(
        `INSERT INTO engram.chunk_reviews(chunk_id,reason,details) VALUES ($1,$2,$3)`,
        [claim.id, flag.reason, flag.details],
      );
  });
}

export async function publishSource(db: PoolClient, sourceId: string) {
  const source = await db.query<{
    ingest_state: string;
    previous_source_id: string | null;
    correction_reason: string | null;
  }>(
    `SELECT ingest_state,previous_source_id,correction_reason FROM engram.sources WHERE id=$1 FOR UPDATE`,
    [sourceId],
  );
  if (source.rows[0].ingest_state === 'published') return false;
  const pending = await db.query(
    `SELECT 1 FROM engram.chunks WHERE source_id=$1 AND processing_state <> 'complete' LIMIT 1`,
    [sourceId],
  );
  if (pending.rowCount) return false;
  const { previous_source_id, correction_reason } = source.rows[0];
  const isCorrection =
    previous_source_id !== null && correction_reason !== null;
  const missing = await db.query(
    `SELECT 1 FROM engram.note_provenance p WHERE p.source_id=$1 AND NOT EXISTS (
      SELECT 1 FROM engram.embeddings e WHERE e.note_id=p.note_id AND e.is_active
      AND (NOT $2::boolean OR (e.model_id,e.model_revision,e.pooling)=($3,$4,$5))
      FOR SHARE
    ) LIMIT 1`,
    [
      sourceId,
      isCorrection,
      embeddingModel.id,
      embeddingModel.revision,
      embeddingModel.pooling,
    ],
  );
  if (missing.rowCount) {
    if (isCorrection)
      throw new CorrectionEmbeddingMismatchError(
        'The replacement has a note without an active vector for the search embedding configuration. Backfill the matching vector before retrying.',
      );
    throw new Error('Source contains a note without an active vector.');
  }
  if (isCorrection) {
    const accepted = await db.query(
      'SELECT 1 FROM engram.note_provenance WHERE source_id=$1 LIMIT 1',
      [sourceId],
    );
    if (!accepted.rowCount)
      throw new EmptyCorrectionError(
        'The replacement has no searchable notes.',
      );
    const { created } = await recordSourceRetirement(db, {
      sourceId: previous_source_id,
      reason: correction_reason,
    });
    if (!created)
      throw new SourceLifecycleError('The predecessor is already retired.');
  }
  await db.query(
    `INSERT INTO engram.note_brain_memberships (note_id,brain_id)
    SELECT DISTINCT p.note_id,(SELECT id FROM engram.brains WHERE name='Inbox') FROM engram.note_provenance p WHERE p.source_id=$1`,
    [sourceId],
  );
  await db.query(
    `UPDATE engram.sources SET ingest_state='published',published_at=now() WHERE id=$1`,
    [sourceId],
  );
  await db.query(
    'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
  );
  return true;
}

export async function readImportResult(
  db: Pool | PoolClient,
  sourceId: string,
) {
  const result = await db.query<{
    sourceId: string;
    status: 'processing' | 'complete';
    originalTokens: number;
    completedChunks: number;
    noteCount: number;
  }>(
    `
    SELECT id AS "sourceId", CASE WHEN ingest_state='published' THEN 'complete' ELSE 'processing' END AS status,
    original_token_count AS "originalTokens", (SELECT count(*)::int FROM engram.chunks WHERE source_id=s.id AND processing_state='complete') AS "completedChunks",
    (SELECT count(DISTINCT p.note_id)::int FROM engram.note_provenance p
      JOIN engram.memory_notes n ON n.id=p.note_id
      WHERE p.source_id=s.id AND n.creation_method<>'merged') AS "noteCount"
    FROM engram.sources s WHERE id=$1`,
    [sourceId],
  );
  return result.rows[0];
}

export class ManualRequestConflictError extends Error {
  constructor() {
    super('Request ID already used with a different payload.');
  }
}

export async function findManualRequest(
  db: Pool | PoolClient,
  requestId: string,
  hash: Buffer,
) {
  const {
    rows: [row],
  } = await db.query<{
    noteId: string;
    sourceId: string;
    chunkId: string;
    brainId: string;
    hash: Buffer;
  }>(
    `
    SELECT r.note_id AS "noteId",r.source_id AS "sourceId",r.chunk_id AS "chunkId",b.id AS "brainId",r.payload_hash AS hash
    FROM engram.manual_requests r CROSS JOIN engram.brains b WHERE b.name='Inbox' AND r.request_id=$1`,
    [requestId],
  );
  if (!row) return;
  if (!hash.equals(row.hash)) throw new ManualRequestConflictError();
  return {
    noteId: row.noteId,
    sourceId: row.sourceId,
    chunkId: row.chunkId,
    brainId: row.brainId,
  };
}

export async function storeManualRequest(
  pool: Pool,
  { requestId, text, sourceLabel, locator }: ManualNoteInput,
  payloadHash: Buffer,
  vector: number[],
  mainBrainId?: string | null,
) {
  const hash = createHash('sha256').update(text).digest();
  const size = Buffer.byteLength(text);
  const tokenCount = countTokens(text);
  return withTransaction(pool, async (db) => {
    // Serialize concurrent writes for the same request only after inference.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      requestId,
    ]);
    const existing = await findManualRequest(db, requestId, payloadHash);
    if (existing) return existing;
    const {
      rows: [{ id: sourceId }],
    } = await db.query<{ id: string }>(
      `INSERT INTO engram.sources(source_key,content_sha256,display_label,original_token_count,tokenizer)
      VALUES($1,$2,$3,$4,$5) RETURNING id`,
      ['manual:' + randomUUID(), hash, sourceLabel, tokenCount, tokenizerName],
    );
    const {
      rows: [{ id: chunkId }],
    } = await db.query<{ id: string }>(
      `INSERT INTO engram.chunks(source_id,ordinal,start_byte,end_byte,token_count,fingerprint_sha256,processing_state)
      VALUES($1,0,0,$2,$3,$4,'complete') RETURNING id`,
      [sourceId, size, tokenCount, hash],
    );
    const noteId = await storeNoteWithEmbedding(
      db,
      sourceId,
      chunkId,
      { text, startByte: 0, endByte: size, vector },
      'manual',
    );
    await saveAgentChoice(db, noteId, mainBrainId);
    await db.query(
      `INSERT INTO engram.manual_requests(request_id,payload_hash,note_id,source_id,chunk_id,locator) VALUES ($1,$2,$3,$4,$5,$6)`,
      [requestId, payloadHash, noteId, sourceId, chunkId, locator],
    );
    await publishSource(db, sourceId);
    const {
      rows: [{ brain_id: brainId }],
    } = await db.query<{ brain_id: string }>(
      'SELECT brain_id FROM engram.note_brain_memberships WHERE note_id=$1',
      [noteId],
    );
    return { noteId, sourceId, chunkId, brainId };
  });
}
