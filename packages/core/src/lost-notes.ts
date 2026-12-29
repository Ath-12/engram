import type { Pool } from 'pg';

export interface LostNoteCount {
  // A known reason code, "other" or "total".
  reason: string;
  droppedNotes: number;
  affectedChunks: number;
  retryableNotes: number;
}

export interface RepairCounts {
  repairedChunks: number;
  addedNotes: number;
  droppedNotes: number;
  unusableChunks: number;
  remainingChunks: number;
}

export class LostNotesViewMissingError extends Error {}

const isMissingRelation = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === '42P01';

// Undefined until migration 0020 is applied. Like the drop history, these
// counts leave out retired sources.
async function countRepairs(pool: Pool): Promise<RepairCounts | undefined> {
  try {
    const { rows } = await pool.query<RepairCounts>(
      `SELECT count(*) FILTER (WHERE r.usable_answer)::int AS "repairedChunks",
        coalesce(sum(r.added_notes),0)::int AS "addedNotes",
        coalesce(sum(r.dropped_notes),0)::int AS "droppedNotes",
        count(*) FILTER (WHERE NOT r.usable_answer)::int AS "unusableChunks",
        (SELECT count(*)::int FROM engram.repairable_chunks) AS "remainingChunks"
      FROM engram.chunk_repairs r JOIN engram.chunks c ON c.id=r.chunk_id
      WHERE r.completed_at IS NOT NULL AND NOT EXISTS (
        SELECT FROM engram.source_retirements s WHERE s.source_id=c.source_id
      )`,
    );
    return rows[0];
  } catch (error) {
    if (isMissingRelation(error)) return undefined;
    throw error;
  }
}

export async function countLostNotes({ pool }: { pool: Pool }) {
  try {
    const { rows } = await pool.query<LostNoteCount>(
      `SELECT reason, dropped_notes::int AS "droppedNotes",
        affected_chunks::int AS "affectedChunks", retryable_notes::int AS "retryableNotes"
      FROM engram.lost_note_counts`,
    );
    return { rows, repairs: await countRepairs(pool) };
  } catch (error) {
    if (isMissingRelation(error)) throw new LostNotesViewMissingError();
    throw error;
  }
}
