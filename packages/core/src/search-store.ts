import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { embeddingModel } from './embed.node.ts';
import type { buildTokenProof } from './token-proof.ts';

const model = [
  embeddingModel.id,
  embeddingModel.revision,
  embeddingModel.pooling,
];

// Share searchable provenance across routing, candidates, evidence and baselines.
const eligible = `
  active_refs AS (
    SELECT * FROM engram.note_refs_with_state WHERE searchable
  ), eligible AS (
    SELECT brain_id, note_id, embedding FROM engram.eligible_note_vectors
    WHERE model_id=$1 AND model_revision=$2 AND pooling=$3
  )`;

export type BrainSummary = {
  id: string;
  name: string;
  summary: string | null;
  searchable_note_count: number;
};
type BrainRow = BrainSummary & {
  centroid_similarity: number | null;
};

export class UnknownBrainError extends Error {
  constructor() {
    super('Unknown brain ID.');
  }
}

export async function loadBrainSummaries(
  db: PoolClient,
  brainId: string | null,
  after: string | null,
  limit: number,
) {
  const { rows } = await db.query<BrainSummary>(
    `WITH ${eligible}
     SELECT b.id, b.name, NULL::text AS summary, count(e.note_id)::int AS searchable_note_count
     FROM engram.brains b LEFT JOIN eligible e ON b.id=e.brain_id
     WHERE ($4::uuid IS NULL OR b.id=$4) AND ($5::uuid IS NULL OR b.id>$5)
     GROUP BY b.id ORDER BY b.id LIMIT $6`,
    [...model, brainId, after, limit],
  );
  return rows;
}

export async function loadBrainNotes(
  db: PoolClient,
  brainId: string,
  after: string | null,
  limit: number,
) {
  const { rows } = await db.query<{ id: string; text: string }>(
    `WITH ${eligible}
     SELECT n.id,n.text FROM eligible e JOIN engram.memory_notes n ON n.id=e.note_id
     WHERE e.brain_id=$4 AND ($5::uuid IS NULL OR n.id>$5)
     ORDER BY n.id LIMIT $6`,
    [...model, brainId, after, limit],
  );
  return rows;
}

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
  SELECT id,name,NULL::text AS summary,searchable_note_count,
    CASE WHEN $5::uuid IS NULL THEN 1-(centroid <=> $4::vector) END AS centroid_similarity
  FROM stats WHERE $5::uuid IS NOT NULL OR vector_norm(centroid)>0
  ORDER BY centroid_similarity DESC NULLS LAST,id LIMIT 1`,
    [...model, vector, brainId ?? null],
  );
  return rows[0];
}

export type Candidate = { id: string; text: string; similarity: number };
export const cosineWeight = 0.85;
export const coverageWeight = 0.15;

export async function fetchCandidates(
  db: PoolClient,
  vector: string,
  brainId: string,
  k: number,
) {
  // The top k by cosine all score at least cosineWeight * kth similarity.
  // Keep every possible tie, even if it requires full keyword coverage.
  const { rows } = await db.query<Candidate>(
    `WITH ${eligible}, scored AS (
    SELECT note_id,1-(embedding <=> $4::vector) AS similarity FROM eligible WHERE brain_id=$5
  ), qualifying AS (
    SELECT * FROM scored WHERE similarity>0.30
  ), score_floor AS (
    SELECT similarity * $7::float8 AS score FROM qualifying
    ORDER BY similarity DESC OFFSET ($6::int - 1) LIMIT 1
  )
  SELECT n.id,n.text,s.similarity FROM qualifying s JOIN engram.memory_notes n ON n.id=s.note_id
  WHERE s.similarity * $7::float8 + $8::float8 >= COALESCE((SELECT score FROM score_floor), 0)
  ORDER BY s.similarity DESC,n.id`,
    [...model, vector, brainId, k, cosineWeight, coverageWeight],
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
export type Evidence = {
  id: string;
  source_references: Reference[];
  open_contradictions: Flag[];
};

export async function loadResultEvidence(
  db: PoolClient,
  ids: string[],
  brainId: string | null,
) {
  const { rows } = await db.query<Evidence>(
    `WITH ${eligible}, lineage AS (
    SELECT input_note_id,result_note_id FROM engram.active_merge_inputs
  ), visible_flags AS (
    SELECT id,rationale,left_note_id,right_note_id FROM engram.visible_contradictions
    WHERE model_id=$1 AND model_revision=$2 AND pooling=$3
  ), flags AS (
    SELECT f.id,hit.note_id,f.rationale,other.note_id AS other_id FROM unnest($4::uuid[]) hit(note_id)
    JOIN visible_flags f ON hit.note_id IN (f.left_note_id,f.right_note_id)
    LEFT JOIN eligible other ON ($5::uuid IS NULL OR other.brain_id=$5) AND other.note_id<>hit.note_id AND other.note_id=
      CASE WHEN hit.note_id=f.left_note_id THEN f.right_note_id ELSE f.left_note_id END
  ), refs AS (
    SELECT r.note_id,jsonb_agg(jsonb_build_object('source_id',r.source_id,'source_label',r.display_label,
      'chunk_id',r.chunk_id,'locator',jsonb_strip_nulls(jsonb_build_object('ordinal',r.ordinal,
      'start_byte',r.span_start_byte,'end_byte',r.span_end_byte,'heading',r.heading,'start_ms',r.start_ms,
      'end_ms',r.end_ms,'manual_locator',mr.locator))) ORDER BY r.source_id,r.ordinal,r.span_start_byte,r.span_end_byte) AS citations
    FROM active_refs r LEFT JOIN engram.manual_requests mr ON mr.source_id=r.source_id AND mr.chunk_id=r.chunk_id
      AND (mr.note_id=r.note_id OR EXISTS (
        SELECT FROM lineage l WHERE l.result_note_id=r.note_id AND l.input_note_id=mr.note_id
      ))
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

export async function loadTokenBaselines(
  db: PoolClient,
  brainId: string | null,
) {
  const {
    rows: [totals],
  } = await db.query<{ whole_library: string; searched_brain: string }>(
    `WITH ${eligible}, source_scope AS (
      SELECT r.source_id, r.original_token_count,
        bool_or(e.brain_id = $4::uuid) AS in_brain
      FROM eligible e JOIN active_refs r USING (note_id)
      GROUP BY r.source_id, r.original_token_count
    )
    SELECT coalesce(sum(original_token_count), 0) AS whole_library,
      coalesce(sum(original_token_count) FILTER (WHERE in_brain), 0) AS searched_brain
    FROM source_scope`,
    [...model, brainId],
  );
  const wholeLibrary = Number(totals.whole_library);
  const searchedBrain = Number(totals.searched_brain);
  if (
    !Number.isSafeInteger(wholeLibrary) ||
    !Number.isSafeInteger(searchedBrain)
  )
    throw new RangeError('Token baseline exceeds the supported integer range.');
  return { wholeLibrary, searchedBrain };
}

export async function insertRetrievalLog(
  db: PoolClient,
  brain: { id: string; name: string } | null,
  route: { mode: 'explicit' | 'automatic'; reason: string },
  proof: ReturnType<typeof buildTokenProof>,
  notes: readonly {
    id: string;
    rank: number;
    similarity: number;
    rerank_score: number;
  }[],
) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO engram.retrieval_logs
      (id, brain_id, brain_name, route_mode, route_reason, tokenizer, tokens_returned,
       whole_library_tokens, searched_brain_tokens)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id,
      brain?.id ?? null,
      brain?.name ?? null,
      route.mode,
      route.reason,
      proof.tokenizer,
      proof.tokens_returned,
      proof.whole_library_baseline.tokens,
      proof.searched_brain_baseline.tokens,
    ],
  );
  if (notes.length) {
    await db.query(
      `INSERT INTO engram.retrieval_log_items (retrieval_id, note_id, rank, similarity, rerank_score)
      SELECT $1, id, rank, similarity, rerank_score
      FROM jsonb_to_recordset($2::jsonb) AS items
        (id uuid, rank integer, similarity double precision, rerank_score double precision)`,
      [
        id,
        JSON.stringify(
          notes.map(({ id, rank, similarity, rerank_score }) => ({
            id,
            rank,
            similarity,
            rerank_score,
          })),
        ),
      ],
    );
  }
  return id;
}
