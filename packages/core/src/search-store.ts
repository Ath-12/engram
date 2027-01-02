import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { embeddingModel } from './embed.node.ts';
import type { buildTokenProof } from './token-proof.ts';

const model = [
  embeddingModel.id,
  embeddingModel.revision,
  embeddingModel.pooling,
];

// Share searchable provenance across scopes, candidates, evidence and baselines.
const eligible = `
  active_refs AS (
    SELECT * FROM engram.note_refs_with_state WHERE searchable
  ), eligible AS (
    SELECT brain_id, note_id, embedding FROM engram.eligible_note_vectors
    WHERE model_id=$1 AND model_revision=$2 AND pooling=$3
  )`;

/** Stands for the notes without a main brain wherever an ID is needed. */
export const unsortedId = '00000000-0000-0000-0000-000000000000';

/** A brain of the dream cycle, or a main brain that the person made. */
export type Scope = { layer: 'automatic' | 'main'; id: string };
const scopeColumn = (scope: Scope | null) =>
  scope?.layer === 'main' ? 'main_brain_id' : 'brain_id';

// Only used once main brains exist, because older databases lack the view.
const eligibleWithMain = `
  active_refs AS (
    SELECT * FROM engram.note_refs_with_state WHERE searchable
  ), eligible AS (
    SELECT v.brain_id, v.note_id, v.embedding,
      coalesce(m.main_brain_id, '${unsortedId}') AS main_brain_id
    FROM engram.eligible_note_vectors v LEFT JOIN engram.note_main_brains m USING(note_id)
    WHERE v.model_id=$1 AND v.model_revision=$2 AND v.pooling=$3
  )`;
const eligibleFor = (scope: Scope | null) =>
  scope?.layer === 'main' ? eligibleWithMain : eligible;

export type BrainSummary = {
  id: string;
  name: string;
  summary: string | null;
  searchable_note_count: number;
};
export class UnknownBrainError extends Error {
  /** The need that named the brain, counted from 1, when there are several. */
  constructor(readonly need?: number) {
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
     GROUP BY b.id
     HAVING $4::uuid IS NOT NULL OR NOT b.automatic OR count(e.note_id)>0
     ORDER BY b.id LIMIT $6`,
    [...model, brainId, after, limit],
  );
  return rows;
}

// Count a note once per file even if several passages support it. Keep
// published files with zero eligible notes and omit retired and manual sources.
const importedFiles = `files AS (
  SELECT s.id, s.display_label, s.published_at FROM engram.sources s
  WHERE s.ingest_state='published'
    AND NOT EXISTS (SELECT FROM engram.source_retirements r WHERE r.source_id=s.id)
    AND NOT EXISTS (SELECT FROM engram.manual_requests m WHERE m.source_id=s.id)
)`;

export async function readLibraryFiles(db: PoolClient) {
  const { rows } = await db.query<{
    id: string;
    label: string;
    imported: string;
    count: number;
  }>(
    `WITH ${eligible}, ${importedFiles}, notes AS (
       SELECT r.source_id,e.note_id FROM active_refs r JOIN eligible e USING(note_id)
     )
     SELECT f.id,f.display_label AS label,
       to_char(f.published_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS imported,
       count(DISTINCT n.note_id)::int AS count
     FROM files f LEFT JOIN notes n ON n.source_id=f.id
     GROUP BY f.id,f.display_label,f.published_at ORDER BY f.published_at DESC,f.id`,
    model,
  );
  return rows;
}

export async function readFileNotes(db: PoolClient, fileId: string) {
  const { rows } = await db.query<{
    id: string;
    text: string;
    brain_id: string;
    brain_name: string;
  }>(
    `WITH ${eligible}, ${importedFiles}, cited AS (
    SELECT r.note_id,min(r.ordinal) AS position FROM active_refs r
    JOIN files f ON f.id=r.source_id WHERE f.id=$4 GROUP BY r.note_id
   )
   SELECT n.id,n.text,e.brain_id,b.name AS brain_name
   FROM cited c JOIN eligible e USING(note_id)
   JOIN engram.memory_notes n ON n.id=c.note_id JOIN engram.brains b ON b.id=e.brain_id
   ORDER BY c.position,n.id`,
    [...model, fileId],
  );
  if (!rows.length) return [];
  const refs = await loadResultEvidence(
    db,
    rows.map((n) => n.id),
    null,
  );
  return rows.map((note) => ({ ...note, ...refs.get(note.id)! }));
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

async function configureVectorSearch(db: PoolClient) {
  // Include pgvector's trusted installation schema only for this transaction.
  await db.query(`SELECT set_config('search_path', 'pg_catalog,' || quote_ident(n.nspname), true)
    FROM pg_extension x JOIN pg_namespace n ON n.oid=x.extnamespace WHERE x.extname='vector'`);
}

export type Candidate = { id: string; text: string; similarity: number };
export const cosineWeight = 0.85;
export const coverageWeight = 0.15;

export async function fetchCandidates(
  db: PoolClient,
  vector: string,
  scope: Scope | null,
  k: number,
) {
  await configureVectorSearch(db);
  // The top k by cosine all score at least cosineWeight * kth similarity.
  // Keep every possible tie, even if it requires full keyword coverage.
  const { rows } = await db.query<
    Candidate & { brain_id: string; brain_name: string }
  >(
    `WITH ${eligibleFor(scope)}, scored AS (
    SELECT brain_id,note_id,1-(embedding <=> $4::vector) AS similarity FROM eligible
    WHERE ($5::uuid IS NULL OR ${scopeColumn(scope)}=$5)
  ), qualifying AS (
    SELECT * FROM scored WHERE similarity>0.30
  ), score_floor AS (
    SELECT similarity * $7::float8 AS score FROM qualifying
    ORDER BY similarity DESC OFFSET ($6::int - 1) LIMIT 1
  )
  SELECT n.id,n.text,s.similarity,s.brain_id,b.name AS brain_name
  FROM qualifying s JOIN engram.brains b ON b.id=s.brain_id
  JOIN engram.memory_notes n ON n.id=s.note_id
  WHERE s.similarity * $7::float8 + $8::float8 >= COALESCE((SELECT score FROM score_floor), 0)
  ORDER BY s.similarity DESC,n.id`,
    [...model, vector, scope?.id ?? null, k, cosineWeight, coverageWeight],
  );
  return rows;
}

export type PassageReference = {
  note_id: string;
  source_id: string;
  chunk_id: string;
  source_label: string;
  content_sha256: string;
  manual: boolean;
  ordinal: number;
  heading: string | null;
  start_ms: number | null;
  end_ms: number | null;
  start_byte: number;
  end_byte: number;
};

// The first 8 characters stand for every ID that starts with them.
const idRange = (id: string) =>
  id.length === 8
    ? [`${id}-0000-0000-0000-000000000000`, `${id}-ffff-ffff-ffff-ffffffffffff`]
    : [id, id];

// Uses the same rules and order as search, so only citable quotes can be opened.
// Short IDs can match several notes or chunks. The caller must check.
export async function loadPassageReferences(
  db: PoolClient,
  noteId: string,
  sourceId: string | null,
  chunkId: string | null,
) {
  const { rows } = await db.query<PassageReference>(
    `WITH ${eligible}
     SELECT r.note_id,r.source_id,r.chunk_id,r.display_label AS source_label,
       encode(s.content_sha256,'hex') AS content_sha256,
       EXISTS(SELECT FROM engram.manual_requests m WHERE m.source_id=r.source_id) AS manual,
       r.ordinal,r.heading,r.start_ms::float8 AS start_ms,r.end_ms::float8 AS end_ms,
       r.span_start_byte::float8 AS start_byte,r.span_end_byte::float8 AS end_byte
     FROM active_refs r JOIN eligible e USING(note_id) JOIN engram.sources s ON s.id=r.source_id
     WHERE r.note_id BETWEEN $4 AND $5 AND ($6::uuid IS NULL OR r.source_id=$6)
       AND ($7::uuid IS NULL OR r.chunk_id BETWEEN $7 AND $8)
     ORDER BY r.source_id,r.ordinal,r.span_start_byte,r.span_end_byte`,
    [
      ...model,
      ...idRange(noteId),
      sourceId,
      ...(chunkId === null ? [null, null] : idRange(chunkId)),
    ],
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
  scope: Scope | null,
) {
  const { rows } = await db.query<Evidence>(
    `WITH ${eligibleFor(scope)}, lineage AS (
    SELECT input_note_id,result_note_id FROM engram.active_merge_inputs
  ), visible_flags AS (
    SELECT id,rationale,left_note_id,right_note_id FROM engram.visible_contradictions
    WHERE model_id=$1 AND model_revision=$2 AND pooling=$3
  ), flags AS (
    SELECT f.id,hit.note_id,f.rationale,other.note_id AS other_id FROM unnest($4::uuid[]) hit(note_id)
    JOIN visible_flags f ON hit.note_id IN (f.left_note_id,f.right_note_id)
    LEFT JOIN eligible other ON ($5::uuid IS NULL OR other.${scopeColumn(scope)}=$5) AND other.note_id<>hit.note_id AND other.note_id=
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
    [...model, ids, scope?.id ?? null],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

export async function loadTokenBaselines(
  db: PoolClient,
  scopes: readonly Scope[],
) {
  const ids = (layer: Scope['layer']) =>
    scopes.filter((scope) => scope.layer === layer).map(({ id }) => id);
  const main = ids('main');
  const {
    rows: [totals],
  } = await db.query<{ whole_library: string; scoped_tokens: string }>(
    `WITH ${main.length ? eligibleWithMain : eligible}, source_scope AS (
      SELECT r.source_id, r.original_token_count,
        bool_or(e.brain_id = ANY($4::uuid[])${main.length ? ' OR e.main_brain_id = ANY($5::uuid[])' : ''}) AS in_brain
      FROM eligible e JOIN active_refs r USING (note_id)
      GROUP BY r.source_id, r.original_token_count
    )
    SELECT coalesce(sum(original_token_count), 0) AS whole_library,
      coalesce(sum(original_token_count) FILTER (WHERE in_brain), 0) AS scoped_tokens
    FROM source_scope`,
    [...model, ids('automatic'), ...(main.length ? [main] : [])],
  );
  const wholeLibrary = Number(totals.whole_library);
  const scopedTokens = Number(totals.scoped_tokens);
  if (
    !Number.isSafeInteger(wholeLibrary) ||
    !Number.isSafeInteger(scopedTokens)
  )
    throw new RangeError('Token baseline exceeds the supported integer range.');
  return { wholeLibrary, scopedTokens };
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
      (proof.searched_brain_baseline ?? proof.contributing_brains_baseline)
        .tokens,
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

/** The order in which the first citation of a note decides its map placement. */
export const firstCitation =
  'r.ordinal,r.span_start_byte,r.source_id,r.span_end_byte,r.chunk_id';

// Only use currently searchable, placed notes. Send neither centroids nor
// embeddings to the client. Shorter cosine distance means closer topics.
const placed = `placed AS (
 SELECT e.* FROM eligible e JOIN engram.current_note_layout p USING(brain_id,note_id)
)`;
/** Two brains are linked when their average notes are close. */
const closestBrains = `
 SELECT a.brain_id AS from_id,b.brain_id AS to_id FROM centers a JOIN centers b ON a.brain_id<b.brain_id
 WHERE (a.center <=> b.center) <= 0.38
 ORDER BY (a.center <=> b.center),a.brain_id,b.brain_id LIMIT 12`;
export async function readTopicLinks(db: PoolClient) {
  await configureVectorSearch(db);
  const { rows } = await db.query<{ from_id: string; to_id: string }>(
    `WITH ${eligible}, ${placed}, centers AS (
  SELECT brain_id,avg(embedding) AS center FROM placed GROUP BY brain_id
  HAVING vector_norm(avg(embedding))>0
 )${closestBrains}`,
    model,
  );
  return rows;
}
/** The same rule between main brains. Unsorted is not a topic. */
export async function readMainBrainLinks(db: PoolClient) {
  await configureVectorSearch(db);
  const { rows } = await db.query<{ from_id: string; to_id: string }>(
    `WITH ${eligibleWithMain}, centers AS (
  SELECT main_brain_id AS brain_id,avg(embedding) AS center FROM eligible
  WHERE main_brain_id<>'${unsortedId}' GROUP BY main_brain_id
  HAVING vector_norm(avg(embedding))>0
 )${closestBrains}`,
    model,
  );
  return rows;
}
const closestToCenter = `
 center AS (SELECT avg(embedding) AS value FROM members)
 SELECT n.id,n.text FROM members m JOIN engram.memory_notes n ON n.id=m.note_id CROSS JOIN center
 ORDER BY m.embedding <=> center.value,n.id LIMIT 3`;
export async function readBrainExamples(db: PoolClient, { layer, id }: Scope) {
  await configureVectorSearch(db);
  const { rows } = await db.query<{ id: string; text: string }>(
    layer === 'main'
      ? `WITH ${eligibleWithMain}, members AS (
  SELECT * FROM eligible WHERE main_brain_id=$4
 ), ${closestToCenter}`
      : `WITH ${eligible}, ${placed}, members AS (
  SELECT * FROM placed WHERE brain_id=$4
 ), ${closestToCenter}`,
    [...model, id],
  );
  return rows;
}

export async function readTopicWords(db: PoolClient) {
  const { rows } = await db.query<{
    name: string;
    text: string;
    labels: string[];
  }>(
    `WITH ${eligible}
 SELECT b.name,n.text,array_agg(DISTINCT r.display_label) AS labels
 FROM eligible e JOIN engram.memory_notes n ON n.id=e.note_id
 JOIN engram.brains b ON b.id=e.brain_id JOIN active_refs r USING(note_id) GROUP BY b.name,n.id`,
    model,
  );
  return rows;
}

/** Searchable notes per main brain, also per removed one. */
export async function countMainBrainNotes(db: PoolClient) {
  const { rows } = await db.query<{ id: string; notes: number }>(
    `WITH ${eligible}
     SELECT coalesce(m.chosen_brain_id,'${unsortedId}') AS id,count(*)::int AS notes
     FROM eligible e LEFT JOIN engram.note_main_brains m USING(note_id) GROUP BY 1`,
    model,
  );
  return new Map(rows.map(({ id, notes }) => [id, notes]));
}

export type CitedNote = {
  note_id: string;
  source_id: string;
  label: string;
  /** Saved as one note, so the source is not a file. */
  manual: boolean;
  heading?: string | null;
};

// One row per note and citation, oldest source first and then in file order.
const citedNotesWith = (columns = '') => `
  SELECT ${columns}r.note_id,r.source_id,r.display_label AS label,r.heading,
    EXISTS(SELECT FROM engram.manual_requests m WHERE m.source_id=r.source_id) AS manual,
    row_number() OVER (ORDER BY s.created_at,s.id,r.ordinal,r.span_start_byte,r.note_id,r.span_end_byte) AS place
  FROM eligible e JOIN active_refs r USING(note_id) JOIN engram.sources s ON s.id=r.source_id`;
const citedNotes = citedNotesWith();

/** Every citation of the notes in one main brain. */
export async function readCitedNotes(db: PoolClient, mainBrainId: string) {
  const { rows } = await db.query<CitedNote>(
    `WITH ${eligibleWithMain}
     SELECT note_id,source_id,label,manual,heading FROM (
       ${citedNotes} WHERE e.main_brain_id=$4
     ) cited ORDER BY place`,
    [...model, mainBrainId],
  );
  return rows;
}

/** Every searchable note with its citations, main brain and originals. */
export async function readNotesToSort(db: PoolClient) {
  const { rows } = await db.query<
    CitedNote & {
      heading: string | null;
      text: string;
      main_brain_id: string | null;
      sorted: boolean;
      originals_differ: boolean;
      originals: string[] | null;
    }
  >(
    `WITH ${eligible}, originals AS (
       SELECT result_note_id AS note_id,array_agg(input_note_id ORDER BY input_note_id) AS originals
       FROM engram.active_merge_inputs GROUP BY 1
     )
     SELECT c.note_id,c.source_id,c.label,c.manual,c.heading,n.text,o.originals,m.main_brain_id,
       coalesce(m.chosen_by IS NOT NULL
         AND m.chosen_brain_id IS NOT DISTINCT FROM m.main_brain_id,false) AS sorted,
       coalesce(m.originals_differ,false) AS originals_differ
     FROM (${citedNotes}) c JOIN engram.memory_notes n ON n.id=c.note_id
     LEFT JOIN originals o USING(note_id) LEFT JOIN engram.note_main_brains m USING(note_id)
     ORDER BY c.place`,
    model,
  );
  return rows;
}

export async function loadNoteTexts(db: PoolClient, ids: readonly string[]) {
  const { rows } = await db.query<{ id: string; text: string }>(
    'SELECT id,text FROM engram.memory_notes WHERE id=ANY($1::uuid[])',
    [ids],
  );
  return new Map(rows.map(({ id, text }) => [id, text]));
}

/** A citation with what the galaxy needs to draw its note. */
export type PlacedNote = CitedNote & {
  main_brain_id: string;
  /** The note is drawn in the group of this citation. */
  home: boolean;
  recent: boolean;
  /** Empty until a dream has placed the note. */
  x: number | null;
  y: number | null;
  z: number | null;
};

/**
 * Every citation of the searchable notes. With note IDs, only those of the main
 * brains that hold these notes.
 */
export async function readPlacedNotes(
  db: PoolClient,
  nearNotes: readonly string[] | null = null,
) {
  // Postgres takes the view with stored positions for a single row and then
  // compares every note with every other one.
  await db.query('SET LOCAL enable_nestloop=off');
  const { rows } = await db.query<PlacedNote>(
    `WITH ${eligibleWithMain}, shown AS (
       SELECT main_brain_id FROM eligible WHERE note_id=ANY($4::uuid[])
     ), cited AS (${citedNotesWith(`e.main_brain_id,
         row_number() OVER (PARTITION BY r.note_id ORDER BY ${firstCitation})=1 AS home,`)}
       WHERE $4::uuid[] IS NULL OR e.main_brain_id IN (SELECT main_brain_id FROM shown)
     )
     SELECT c.note_id,c.source_id,c.label,c.manual,c.main_brain_id,c.home,
       n.created_at >= now() - interval '24 hours' AS recent,p.x,p.y,p.z
     FROM cited c JOIN engram.memory_notes n ON n.id=c.note_id
     LEFT JOIN engram.current_note_layout p ON p.note_id=c.note_id
     ORDER BY c.place`,
    [...model, nearNotes],
  );
  return rows;
}

/** The text of the given notes, as far as search can find them. */
export async function readSearchableNotes(
  db: PoolClient,
  ids: readonly string[],
) {
  const { rows } = await db.query<{
    id: string;
    text: string;
    primary_source_id: string;
  }>(
    `WITH ${eligible}
     SELECT n.id,n.text,(
       SELECT r.source_id FROM active_refs r WHERE r.note_id=n.id
       ORDER BY ${firstCitation} LIMIT 1
     ) AS primary_source_id
     FROM eligible e JOIN engram.memory_notes n ON n.id=e.note_id
     WHERE n.id=ANY($4::uuid[]) ORDER BY n.id`,
    [...model, ids],
  );
  return rows;
}
