import type { PoolClient } from 'pg';
import { embeddingModel } from './embed.node.ts';

const model = [
  embeddingModel.id,
  embeddingModel.revision,
  embeddingModel.pooling,
];

// One definition of searchable provenance for routing, candidates and flag details.
const eligible = `
  refs_with_state AS NOT MATERIALIZED (
    SELECT p.*, s.display_label, c.ordinal, c.heading, c.start_ms, c.end_ms,
      s.ingest_state='published' AND c.processing_state='complete' AS searchable
    FROM engram.note_provenance p
    JOIN engram.sources s ON s.id=p.source_id
    JOIN engram.chunks c ON c.id=p.chunk_id
  ), active_refs AS (
    SELECT * FROM refs_with_state WHERE searchable
  ), eligible AS (
    SELECT m.brain_id, m.note_id, e.embedding
    FROM engram.note_brain_memberships m JOIN engram.embeddings e USING(note_id)
    WHERE e.is_active AND e.model_id=$1 AND e.model_revision=$2 AND e.pooling=$3
      AND EXISTS (SELECT FROM active_refs r WHERE r.note_id=m.note_id)
      AND NOT EXISTS (
        SELECT FROM refs_with_state r WHERE r.note_id=m.note_id AND NOT r.searchable
      )
  )`;

type BrainRow = {
  id: string;
  name: string;
  searchable_note_count: number;
  centroid_similarity: number | null;
};
export async function selectSearchBrain(
  db: PoolClient,
  vector: string,
  brainId?: string,
) {
  // Include pgvector's trusted installation schema only for this transaction.
  await db.query(`SELECT set_config('search_path', 'pg_catalog,' || quote_ident(n.nspname), true)
    FROM pg_extension x JOIN pg_namespace n ON n.oid=x.extnamespace WHERE x.extname='vector'`);
  const { rows } = await db.query<BrainRow>(
    `WITH ${eligible}, stats AS (
    SELECT b.id, b.name, count(e.note_id)::int AS searchable_note_count, avg(e.embedding) AS centroid
    FROM engram.brains b LEFT JOIN eligible e ON b.id=e.brain_id
    WHERE $5::uuid IS NULL OR b.id=$5 GROUP BY b.id
  )
  SELECT id,name,searchable_note_count,
    CASE WHEN $5::uuid IS NULL THEN 1-(centroid <=> $4::vector) END AS centroid_similarity
  FROM stats WHERE $5::uuid IS NOT NULL OR vector_norm(centroid)>0
  ORDER BY centroid_similarity DESC NULLS LAST,id LIMIT 1`,
    [...model, vector, brainId ?? null],
  );
  return rows[0];
}

export type Candidate = { id: string; text: string; similarity: number };
export async function fetchCandidates(
  db: PoolClient,
  vector: string,
  brainId: string,
  k: number,
) {
  const { rows } = await db.query<Candidate>(
    `WITH ${eligible}, scored AS (
    SELECT note_id,1-(embedding <=> $4::vector) AS similarity FROM eligible WHERE brain_id=$5
  )
  SELECT n.id,n.text,s.similarity FROM scored s JOIN engram.memory_notes n ON n.id=s.note_id
  WHERE similarity>0.30 ORDER BY similarity DESC,n.id LIMIT $6`,
    [...model, vector, brainId, 4 * k],
  );
  return rows;
}

type Reference = {
  source_id: string;
  source_label: string;
  chunk_id: string;
  locator: {
    ordinal: number;
    start_byte: number;
    end_byte: number;
    heading?: string;
    start_ms?: number;
    end_ms?: number;
    manual_locator?: string;
  };
};
type Flag = {
  id: string;
  other_claim?: { id: string; text: string; source_references: Reference[] };
  rationale?: string;
};
type Evidence = {
  id: string;
  source_references: Reference[];
  open_contradictions: Flag[];
};

export async function loadResultEvidence(
  db: PoolClient,
  ids: string[],
  brainId: string,
) {
  const { rows } = await db.query<Evidence>(
    `WITH ${eligible}, flags AS (
    SELECT f.id,hit.note_id,f.rationale,other.note_id AS other_id FROM unnest($4::uuid[]) hit(note_id)
    JOIN engram.contradictions f ON f.status='open' AND hit.note_id IN (f.left_note_id,f.right_note_id)
    LEFT JOIN eligible other ON other.brain_id=$5 AND other.note_id=
      CASE WHEN hit.note_id=f.left_note_id THEN f.right_note_id ELSE f.left_note_id END
  ), refs AS (
    SELECT r.note_id,jsonb_agg(jsonb_build_object('source_id',r.source_id,'source_label',r.display_label,
      'chunk_id',r.chunk_id,'locator',jsonb_strip_nulls(jsonb_build_object('ordinal',r.ordinal,
      'start_byte',r.span_start_byte,'end_byte',r.span_end_byte,'heading',r.heading,'start_ms',r.start_ms,
      'end_ms',r.end_ms,'manual_locator',mr.locator))) ORDER BY r.source_id,r.ordinal,r.span_start_byte,r.span_end_byte) AS citations
    FROM active_refs r LEFT JOIN engram.manual_requests mr ON mr.note_id=r.note_id AND mr.chunk_id=r.chunk_id
    WHERE r.note_id=ANY($4) OR r.note_id IN (SELECT other_id FROM flags) GROUP BY r.note_id
  )
  SELECT r.note_id AS id,r.citations AS source_references,coalesce((
    SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',f.id,
      'other_claim',CASE WHEN n.id IS NOT NULL THEN jsonb_build_object('id',n.id,'text',n.text,'source_references',o.citations) END,
      'rationale',CASE WHEN n.id IS NOT NULL THEN f.rationale END)) ORDER BY f.id)
    FROM flags f LEFT JOIN engram.memory_notes n ON n.id=f.other_id
    LEFT JOIN refs o ON o.note_id=f.other_id WHERE f.note_id=r.note_id
  ),'[]'::jsonb) AS open_contradictions FROM refs r WHERE r.note_id=ANY($4)`,
    [...model, ids, brainId],
  );
  return new Map(rows.map((row) => [row.id, row]));
}
