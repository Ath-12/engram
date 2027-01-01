import type { Pool, PoolClient } from 'pg';
import type { Embedder } from './embed.ts';
import { createLocalEmbedder } from './embed.node.ts';
import { withTransaction } from './ingest-store.ts';
import { needLimits, shareNotes } from './needs.ts';
import {
  cosineWeight,
  coverageWeight,
  loadBrainSummaries,
  fetchCandidates,
  insertRetrievalLog,
  loadResultEvidence,
  loadTokenBaselines,
  UnknownBrainError,
  type BrainSummary,
  type Candidate,
  type Evidence,
} from './search-store.ts';
import { buildTokenProof } from './token-proof.ts';

export type SearchNeed = { query: string; brain_id?: string };
export type SearchInput = SearchNeed & { k?: number };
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
export function rerankCandidates<T extends Candidate>(
  query: string,
  candidates: T[],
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

function checkNeed({ query, brain_id }: SearchNeed) {
  if (typeof query !== 'string' || !query.trim())
    throw new Error('A nonempty query is required.');
  if (
    brain_id !== undefined &&
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(brain_id)
  )
    throw new Error('Invalid brain ID.');
}

function withSearch<T>(
  pool: Pool,
  readOnly: boolean,
  work: (db: PoolClient) => Promise<T>,
) {
  return withTransaction(pool, async (db) => {
    await db.query(
      readOnly
        ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'
        : 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ WRITE',
    );
    await db.query('SET LOCAL ROLE engram_search');
    return work(db);
  });
}

async function loadBrain(db: PoolClient, brainId?: string, need?: number) {
  if (!brainId) return null;
  const [brain] = await loadBrainSummaries(db, brainId, null, 1);
  if (!brain) throw new UnknownBrainError(need);
  return brain;
}

/**
 * Searches each need on its own and shares k places between them. One call
 * writes one retrieval log, so the library is counted once.
 */
export async function searchNeeds(
  { needs, k }: { needs: readonly SearchNeed[]; k: number },
  { pool, embed = defaultEmbed }: SearchRuntime,
) {
  if (needs.length < needLimits.min || needs.length > needLimits.max)
    throw new RangeError(`Pass ${needLimits.min} to ${needLimits.max} needs.`);
  needs.forEach(checkNeed);
  if (!Number.isInteger(k) || k < needs.length || k > 20)
    throw new RangeError(
      'k must be an integer from the number of needs to 20.',
    );
  const vectors: string[] = [];
  for (const { query } of needs)
    vectors.push(JSON.stringify(await embed(query)));
  return withSearch(pool, false, async (db) => {
    const searched: {
      brain: BrainSummary | null;
      ranked: Awaited<ReturnType<typeof rankNotes>>;
    }[] = [];
    for (const [index, { query, brain_id }] of needs.entries()) {
      const brain = await loadBrain(db, brain_id, index + 1);
      searched.push({
        brain,
        ranked: await rankNotes(
          db,
          vectors[index],
          brain?.id ?? null,
          query,
          k,
        ),
      });
    }
    const shared = shareNotes(
      searched.map(({ ranked }) => ranked),
      k,
    );

    // Like a single search, a need limited to a brain shows no claims from
    // outside it. A note that also serves an open need shows them.
    const scopes = new Map<string | null, string[]>();
    for (const { note, needs } of shared) {
      const open = needs.some((need) => !searched[need - 1].brain);
      const scope = open ? null : note.brain_id;
      scopes.set(scope, [...(scopes.get(scope) ?? []), note.id]);
    }
    const evidence = new Map<string, Evidence>();
    for (const [scope, ids] of scopes)
      for (const [id, found] of await loadResultEvidence(db, ids, scope))
        evidence.set(id, found);

    const chosen = searched.filter(({ brain }) => brain).length;
    const route = {
      mode: 'automatic' as const,
      reason: `Searched ${needs.length} needs in one call, ${chosen} of them in a chosen brain.`,
    };
    const notes = shared.map(({ note, needs }, index) => ({
      ...note,
      ...evidence.get(note.id)!,
      rank: index + 1,
      route_reason: route.reason,
      needs,
    }));
    const { wholeLibrary, scopedTokens } = await loadTokenBaselines(db, [
      ...new Set([
        ...searched.flatMap(({ brain }) => (brain ? [brain.id] : [])),
        ...notes.map(({ brain_id }) => brain_id),
      ]),
    ]);
    const proof = buildTokenProof(
      notes,
      wholeLibrary,
      scopedTokens,
      route.mode,
    );
    return {
      search_id: await insertRetrievalLog(db, null, route, proof, notes),
      brain: null,
      route,
      needs: searched.map(({ brain }) => ({ brain })),
      notes,
      proof,
    };
  });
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
  checkNeed({ query, brain_id });
  if (!Number.isInteger(k) || k < 1 || k > 20)
    throw new RangeError('k must be an integer from 1 to 20.');
  const vector = JSON.stringify(await embed(query));
  return withSearch(pool, readOnly, async (db) => {
    const brain = await loadBrain(db, brain_id);
    const route = brain
      ? {
          mode: 'explicit' as const,
          reason: 'You selected this brain explicitly.',
        }
      : { mode: 'automatic' as const, reason: 'Searched all brains.' };
    const notes =
      brain && !brain.searchable_note_count
        ? []
        : await loadRankedNotes(
            db,
            vector,
            brain?.id ?? null,
            query,
            k,
            route.reason,
          );
    const scope = brain
      ? [brain.id]
      : [...new Set(notes.map((note) => note.brain_id))];
    const { wholeLibrary, scopedTokens } = await loadTokenBaselines(db, scope);
    const proof = buildTokenProof(
      notes,
      wholeLibrary,
      scopedTokens,
      route.mode,
    );
    const search_id = readOnly
      ? null
      : await insertRetrievalLog(db, brain, route, proof, notes);
    const emptyReason = !brain
      ? 'No note in the library scored above the 0.30 similarity cutoff.'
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
async function rankNotes(
  db: PoolClient,
  vector: string,
  brainId: string | null,
  query: string,
  k: number,
) {
  return rerankCandidates(
    query,
    await fetchCandidates(db, vector, brainId, k),
    k,
  );
}

async function loadRankedNotes(
  db: PoolClient,
  vector: string,
  brainId: string | null,
  query: string,
  k: number,
  reason: string,
) {
  const ranked = await rankNotes(db, vector, brainId, query, k);
  const evidence = await loadResultEvidence(
    db,
    ranked.map((note) => note.id),
    brainId,
  );
  return ranked.map((note, index) => ({
    ...note,
    ...evidence.get(note.id)!,
    rank: index + 1,
    route_reason: reason,
  }));
}
type SearchRun = Awaited<ReturnType<typeof runSearch>>;
type SearchResponse = Omit<SearchRun, 'search_id'>;
export type SearchResult = SearchResponse & {
  search_id: NonNullable<SearchRun['search_id']>;
};
export type ReadOnlySearchResult = SearchResponse & { search_id: null };
