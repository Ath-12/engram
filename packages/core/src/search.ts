import type { Pool, PoolClient } from 'pg';
import type { Embedder } from './embed.ts';
import { createLocalEmbedder } from './embed.node.ts';
import { withTransaction } from './ingest-store.ts';
import {
  cosineWeight,
  coverageWeight,
  selectSearchBrain,
  fetchCandidates,
  insertRetrievalLog,
  loadResultEvidence,
  loadTokenBaselines,
  UnknownBrainError,
  type Candidate,
} from './search-store.ts';
import { buildTokenProof } from './token-proof.ts';

export type SearchInput = { query: string; brain_id?: string; k?: number };
export type SearchRuntime = { pool: Pool; embed?: Embedder };
const defaultEmbed = createLocalEmbedder();
const stopWords = new Set(
  'a an and are as at be by for from how i in is it me of on or the to what with'.split(
    ' ',
  ),
);

export function meaningfulTerms(text: string) {
  return new Set(
    (
      text
        .normalize('NFKC')
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((term) => !stopWords.has(term)),
  );
}
export function queryTermCoverage(query: Set<string>, note: string) {
  if (!query.size) return 0;
  const terms = meaningfulTerms(note);
  return [...query].filter((term) => terms.has(term)).length / query.size;
}
export function rerankCandidates(
  query: string,
  candidates: Candidate[],
  k: number,
) {
  const terms = meaningfulTerms(query);
  return candidates
    .map((note) => ({
      ...note,
      rerank_score:
        cosineWeight * note.similarity +
        coverageWeight * queryTermCoverage(terms, note.text),
    }))
    .sort(
      (a, b) =>
        b.rerank_score - a.rerank_score ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, k);
}

export function searchMemory(
  input: SearchInput,
  runtime: SearchRuntime & { readOnly: true },
): Promise<ReadOnlySearchResult>;
export function searchMemory(
  input: SearchInput,
  runtime: SearchRuntime & { readOnly?: false },
): Promise<SearchResult>;
export function searchMemory(
  input: SearchInput,
  runtime: SearchRuntime & { readOnly?: boolean },
) {
  return runSearch(input, runtime);
}

async function runSearch(
  { query, brain_id, k = 5 }: SearchInput,
  {
    pool,
    embed = defaultEmbed,
    readOnly = false,
  }: SearchRuntime & {
    readOnly?: boolean;
  },
) {
  if (typeof query !== 'string' || !query.trim())
    throw new Error('A nonempty query is required.');
  if (!Number.isInteger(k) || k < 1 || k > 20)
    throw new RangeError('k must be an integer from 1 to 20.');
  if (
    brain_id !== undefined &&
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(brain_id)
  )
    throw new Error('Invalid brain ID.');
  const vector = JSON.stringify(await embed(query));
  return withTransaction(pool, async (db) => {
    await db.query(
      readOnly
        ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'
        : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ WRITE',
    );
    await db.query('SET LOCAL ROLE engram_search');
    const selected = await selectSearchBrain(db, vector, brain_id);
    if (brain_id && !selected) throw new UnknownBrainError();
    const brain = selected
      ? {
          id: selected.id,
          name: selected.name,
          summary: selected.summary,
          searchable_note_count: selected.searchable_note_count,
        }
      : null;
    const mode: 'explicit' | 'automatic' = brain_id ? 'explicit' : 'automatic';
    const reason = !brain
      ? 'No searchable brain has a usable centroid.'
      : brain_id
        ? 'You selected this brain explicitly.'
        : 'This brain had the highest centroid similarity.';
    const route = {
      mode,
      reason,
      ...(selected?.centroid_similarity != null
        ? { centroid_similarity: selected.centroid_similarity }
        : {}),
    };
    const notes = brain?.searchable_note_count
      ? await loadRankedNotes(db, vector, brain, query, k, reason)
      : [];
    const { wholeLibrary, searchedBrain } = await loadTokenBaselines(
      db,
      brain?.id ?? null,
    );
    const proof = buildTokenProof(notes, wholeLibrary, searchedBrain);
    const search_id = readOnly
      ? null
      : await insertRetrievalLog(db, brain, route, proof, notes);
    const emptyReason = !brain
      ? reason
      : !brain.searchable_note_count
        ? `${brain.name} contains no searchable notes.`
        : `No note in ${brain.name} scored above the 0.30 similarity cutoff.`;
    return {
      search_id,
      brain,
      route,
      notes,
      proof,
      ...(!notes.length ? { empty_reason: emptyReason } : {}),
    };
  });
}
async function loadRankedNotes(
  db: PoolClient,
  vector: string,
  brain: { id: string; name: string },
  query: string,
  k: number,
  reason: string,
) {
  const ranked = rerankCandidates(
    query,
    await fetchCandidates(db, vector, brain.id, k),
    k,
  );
  const evidence = await loadResultEvidence(
    db,
    ranked.map((note) => note.id),
    brain.id,
  );
  return ranked.map((note, index) => ({
    ...note,
    ...evidence.get(note.id)!,
    rank: index + 1,
    brain_id: brain.id,
    brain_name: brain.name,
    route_reason: reason,
  }));
}
type SearchRun = Awaited<ReturnType<typeof runSearch>>;
type SearchResponse = Omit<SearchRun, 'search_id'>;
export type SearchResult = SearchResponse & {
  search_id: NonNullable<SearchRun['search_id']>;
};
export type ReadOnlySearchResult = SearchResponse & { search_id: null };
