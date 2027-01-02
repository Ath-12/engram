import { legacyName, topicWords } from './topic-words.ts';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from './ingest-store.ts';
import {
  loadBrainNotes,
  readLibraryFiles,
  readFileNotes,
  readTopicLinks,
  readTopicWords,
  readBrainExamples,
  loadBrainSummaries,
  loadResultEvidence,
  UnknownBrainError,
  type Evidence,
} from './search-store.ts';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type PageInput = { cursor?: string; limit?: number };

export class BrainInputError extends Error {}

function encodePageCursor(scope: string, id: string) {
  return Buffer.from(`${scope}:${id}`).toString('base64url');
}

function decodePageCursor(scope: string, cursor: string | undefined) {
  if (cursor === undefined) return null;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(cursor))
    throw new BrainInputError('Invalid page cursor.');
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const id = decoded.slice(scope.length + 1);
  if (!uuid.test(id) || encodePageCursor(scope, id) !== cursor)
    throw new BrainInputError('Invalid page cursor.');
  return id;
}

function readPageOptions(scope: string, { cursor, limit = 20 }: PageInput) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new BrainInputError('Limit must be an integer from 1 to 100.');
  return { after: decodePageCursor(scope, cursor), limit };
}

export function withBrainRead<T>(
  pool: Pool,
  work: (db: PoolClient) => Promise<T>,
) {
  return withTransaction(pool, async (db) => {
    await db.query(
      'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY',
    );
    await db.query('SET LOCAL ROLE engram_search');
    return work(db);
  });
}

export function listNoteCoordinates({ pool }: { pool: Pool }) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<{
      run_id: string;
      note_id: string;
      brain_id: string;
      x: number;
      y: number;
      z: number;
    }>(`SELECT run_id, note_id, brain_id, x, y, z
        FROM engram.current_note_layout ORDER BY brain_id, note_id`);
    return rows;
  });
}

// The earliest cited passage determines the map placement. Retrieval keeps its
// existing citation order, which groups references by source.
const primaryMapSource = `
    SELECT r.source_id FROM engram.note_refs_with_state r
    WHERE r.note_id=p.note_id AND r.searchable
    ORDER BY r.ordinal,r.span_start_byte,r.source_id,r.span_end_byte,r.chunk_id
    LIMIT 1`;

export function listLibraryFiles({ pool }: { pool: Pool }) {
  return withBrainRead(pool, readLibraryFiles);
}

export function loadFileNotes(fileId: string, { pool }: { pool: Pool }) {
  if (!uuid.test(fileId)) throw new BrainInputError('Invalid file ID.');
  return withBrainRead(pool, (db) => readFileNotes(db, fileId));
}

export function loadBrainMap({ pool }: { pool: Pool }) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<{
      note_id: string;
      brain_id: string;
      brain_name: string;
      x: number;
      y: number;
      z: number;
      recent?: boolean;
      primary_source_id: string;
      sources: { id: string; label: string }[];
    }>(`SELECT p.note_id,p.brain_id,b.name AS brain_name,p.x,p.y,p.z,
          n.created_at >= now() - interval '24 hours' AS recent, primary_ref.source_id AS primary_source_id, refs.sources
        FROM engram.current_note_layout p JOIN engram.brains b ON b.id=p.brain_id
        JOIN engram.memory_notes n ON n.id=p.note_id
        JOIN LATERAL (${primaryMapSource}) primary_ref ON true
        CROSS JOIN LATERAL (
          SELECT jsonb_agg(jsonb_build_object('id',r.source_id,'label',r.display_label)
                    ORDER BY r.source_id) AS sources
          FROM (SELECT DISTINCT source_id,display_label FROM engram.note_refs_with_state
                WHERE note_id=p.note_id AND searchable) r
        ) refs
        ORDER BY p.brain_id,p.note_id`);
    return rows;
  });
}

export function loadMapLabelTexts(
  brainId: string,
  sourceId: string,
  noteIds: readonly string[],
  { pool }: { pool: Pool },
) {
  if (
    !uuid.test(brainId) ||
    !uuid.test(sourceId) ||
    noteIds.length < 1 ||
    noteIds.length > 32 ||
    noteIds.some((id) => !uuid.test(id))
  ) {
    throw new BrainInputError('Invalid map label selection.');
  }
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<{ id: string; text: string }>(
      `SELECT n.id,n.text FROM engram.current_note_layout p
        JOIN engram.memory_notes n ON n.id=p.note_id
        JOIN LATERAL (${primaryMapSource}) primary_ref ON true
        WHERE p.brain_id=$1 AND primary_ref.source_id=$2 AND p.note_id=ANY($3::uuid[])
        ORDER BY n.id`,
      [brainId, sourceId, noteIds],
    );
    return rows;
  });
}

export function getMapNote(noteId: string, { pool }: { pool: Pool }) {
  if (!uuid.test(noteId)) throw new BrainInputError('Invalid note ID.');
  return withBrainRead(pool, async (db) => {
    const {
      rows: [note],
    } = await db.query<{ id: string; text: string; primary_source_id: string }>(
      `SELECT n.id,n.text,primary_ref.source_id AS primary_source_id
        FROM engram.current_note_layout p JOIN engram.memory_notes n ON n.id=p.note_id
        JOIN LATERAL (${primaryMapSource}) primary_ref ON true WHERE n.id=$1`,
      [noteId],
    );
    if (!note) return null;
    const evidence = (await loadResultEvidence(db, [note.id], null)).get(
      note.id,
    );
    return evidence ? { ...note, ...evidence } : null;
  });
}

export function listBrains(input: PageInput, { pool }: { pool: Pool }) {
  const scope = 'list';
  const { after, limit } = readPageOptions(scope, input);
  return withBrainRead(pool, async (db) => {
    const rows = await loadBrainSummaries(db, null, after, limit + 1);
    return {
      brains: rows.slice(0, limit),
      next_cursor:
        rows.length > limit
          ? encodePageCursor(scope, rows[limit - 1].id)
          : null,
    };
  });
}

export function getBrain(
  { brain_id, ...page }: PageInput & { brain_id: string },
  { pool }: { pool: Pool },
) {
  if (!uuid.test(brain_id)) throw new BrainInputError('Invalid brain ID.');
  const scope = `brain:${brain_id.toLowerCase()}`;
  const { after, limit } = readPageOptions(scope, page);
  return withBrainRead(pool, async (db) => {
    const [brain] = await loadBrainSummaries(db, brain_id, null, 1);
    if (!brain) throw new UnknownBrainError();
    const rows = await loadBrainNotes(db, brain.id, after, limit + 1);
    const page = rows.slice(0, limit);
    const evidence = page.length
      ? await loadResultEvidence(
          db,
          page.map(({ id }) => id),
          { layer: 'automatic', id: brain.id },
        )
      : new Map<string, Evidence>();
    return {
      brain,
      notes: page.map((note) => ({ ...note, ...evidence.get(note.id)! })),
      next_cursor:
        rows.length > limit
          ? encodePageCursor(scope, rows[limit - 1].id)
          : null,
    };
  });
}

export function loadTopicLinks({ pool }: { pool: Pool }) {
  return withBrainRead(pool, readTopicLinks);
}
export function loadBrainExamples(id: string, { pool }: { pool: Pool }) {
  if (!uuid.test(id)) throw new BrainInputError('Invalid brain ID.');
  return withBrainRead(pool, (db) => readBrainExamples(db, id));
}

// Web presentation only. Stored names and MCP responses stay unchanged.
export async function displayBrainNames(
  names: string[],
  { pool }: { pool: Pool },
) {
  const mapping = names.some(legacyName)
    ? await withBrainRead(pool, async (db) => {
        const rows = await readTopicWords(db);
        return topicWords(
          rows,
          rows.map((r) => r.name),
        );
      })
    : new Map<string, string>();
  return (name: string) =>
    mapping.get(name) ?? (legacyName(name) ? 'Related notes' : name);
}
