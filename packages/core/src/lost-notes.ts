import type { Pool } from 'pg';

export interface LostNoteCount {
  // A known reason code, "other" or "total".
  reason: string;
  droppedNotes: number;
  affectedChunks: number;
  retryableNotes: number;
}

export class LostNotesViewMissingError extends Error {}

export async function countLostNotes({ pool }: { pool: Pool }) {
  try {
    const { rows } = await pool.query<LostNoteCount>(
      `SELECT reason, dropped_notes::int AS "droppedNotes",
        affected_chunks::int AS "affectedChunks", retryable_notes::int AS "retryableNotes"
      FROM engram.lost_note_counts`,
    );
    return rows;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === '42P01')
      throw new LostNotesViewMissingError();
    throw error;
  }
}
