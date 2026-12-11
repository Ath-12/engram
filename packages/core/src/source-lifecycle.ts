import type { Pool, PoolClient } from 'pg';
import { withTransaction } from './ingest-store.ts';

export interface RetireSourceInput {
  sourceId: string;
  reason: string;
}

export const sourceIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class SourceLifecycleError extends Error {}

export function validateRetirement({ sourceId, reason }: RetireSourceInput) {
  if (!sourceIdPattern.test(sourceId) || !reason.trim())
    throw new SourceLifecycleError(
      'A source ID and a retirement reason are required.',
    );
}

type Retirement = { sourceId: string; reason: string; retiredAt: Date };
const retirementFields =
  'source_id AS "sourceId", reason, retired_at AS "retiredAt"';

export async function recordSourceRetirement(
  db: PoolClient,
  input: RetireSourceInput,
) {
  const { sourceId, reason } = input;
  const source = await db.query<{ ingest_state: string }>(
    'SELECT ingest_state FROM engram.sources WHERE id=$1 FOR NO KEY UPDATE',
    [sourceId],
  );
  if (source.rows[0]?.ingest_state !== 'published')
    throw new SourceLifecycleError('Select a published source version.');

  // Read retirement after acquiring the source lock so a competing commit is visible.
  const existing = await db.query<Retirement>(
    `SELECT ${retirementFields} FROM engram.source_retirements WHERE source_id=$1`,
    [sourceId],
  );
  if (existing.rows.length) {
    if (existing.rows[0].reason !== reason)
      throw new SourceLifecycleError(
        'This version already has a different retirement reason.',
      );
    return { retirement: existing.rows[0], created: false };
  }
  const inserted = await db.query<Retirement>(
    `INSERT INTO engram.source_retirements(source_id, reason) VALUES ($1,$2) RETURNING ${retirementFields}`,
    [sourceId, reason],
  );
  return { retirement: inserted.rows[0], created: true };
}

export async function retireSource(
  input: RetireSourceInput,
  { pool }: { pool: Pool },
) {
  validateRetirement(input);
  return withTransaction(pool, async (db) => {
    const { retirement, created } = await recordSourceRetirement(db, input);
    if (created)
      await db.query(
        'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
      );
    return retirement;
  });
}

export async function getSourceHistory(
  { sourceId }: { sourceId: string },
  { pool }: { pool: Pool },
) {
  if (!sourceIdPattern.test(sourceId))
    throw new SourceLifecycleError('Invalid source version ID.');
  const result = await pool.query<{
    sourceId: string;
    sourceKey: string;
    label: string;
    previousSourceId: string | null;
    successorIds: string[];
    status: string;
    reason: string | null;
    retiredAt: Date | null;
    notes: {
      noteId: string;
      text: string;
      chunkId: string;
      startByte: number;
      endByte: number;
    }[];
  }>(
    `
    SELECT s.id AS "sourceId", s.source_key AS "sourceKey", s.display_label AS label,
      s.previous_source_id AS "previousSourceId", s.ingest_state AS status, r.reason, r.retired_at AS "retiredAt",
      ARRAY(SELECT id FROM engram.sources WHERE previous_source_id=s.id AND ingest_state='published' ORDER BY id) AS "successorIds",
      (SELECT coalesce(jsonb_agg(jsonb_build_object('noteId',n.id,'text',n.text,'chunkId',p.chunk_id,
        'startByte',p.span_start_byte,'endByte',p.span_end_byte) ORDER BY p.chunk_id,p.span_start_byte,p.span_end_byte,n.id),'[]'::jsonb)
        FROM engram.note_provenance p JOIN engram.memory_notes n ON n.id=p.note_id WHERE p.source_id=s.id) AS notes
    FROM engram.sources s LEFT JOIN engram.source_retirements r ON r.source_id=s.id WHERE s.id=$1`,
    [sourceId],
  );
  if (!result.rows.length)
    throw new SourceLifecycleError('Unknown source version.');
  return result.rows[0];
}
