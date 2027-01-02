import type { Pool, PoolClient } from 'pg';
import type { Embedder } from './embed.ts';
import { createLocalEmbedder } from './embed.node.ts';
import { withTransaction } from './ingest-store.ts';
import {
  chooseMainBrain,
  readMainBrains,
  unsortedBrain,
} from './main-brains.ts';
import { needLimits, shareNotes } from './needs.ts';
import {
  cosineWeight,
  coverageWeight,
  countMainBrainNotes,
  loadBrainSummaries,
  fetchCandidates,
  insertRetrievalLog,
  loadResultEvidence,
  loadTokenBaselines,
  UnknownBrainError,
  type BrainSummary,
  type Candidate,
  type Evidence,
  type Scope,
} from './search-store.ts';
import { buildTokenProof } from './token-proof.ts';

export type SearchNeed = {
  query: string;
  brain_id?: string;
  /** The name of a main brain, or Unsorted. Not together with brain_id. */
  main_brain?: string;
};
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

function checkNeed({ query, brain_id, main_brain }: SearchNeed) {
  if (typeof query !== 'string' || !query.trim())
    throw new Error('A nonempty query is required.');
  if (brain_id !== undefined && main_brain !== undefined)
    throw new Error('Pass either brain_id or main_brain.');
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

type ChosenBrain = { brain: BrainSummary; scope: Scope };

async function loadBrain(
  db: PoolClient,
  { brain_id, main_brain }: Omit<SearchNeed, 'query'>,
  need?: number,
): Promise<ChosenBrain | null> {
  if (main_brain !== undefined) {
    const brains = await readMainBrains(db);
    const { id, name, description } = chooseMainBrain(brains, main_brain, need);
    const counts = await countMainBrainNotes(db);
    const total = [...counts.values()].reduce((sum, notes) => sum + notes, 0);
    const sorted = brains.reduce((sum, b) => sum + (counts.get(b.id) ?? 0), 0);
    return {
      brain: {
        id,
        name,
        summary: description,
        searchable_note_count:
          id === unsortedBrain.id ? total - sorted : (counts.get(id) ?? 0),
      },
      scope: { layer: 'main', id },
    };
  }
  if (!brain_id) return null;
  const [brain] = await loadBrainSummaries(db, brain_id, null, 1);
  if (!brain) throw new UnknownBrainError(need);
  return { brain, scope: { layer: 'automatic', id: brain.id } };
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
      chosen: ChosenBrain | null;
      ranked: Awaited<ReturnType<typeof rankNotes>>;
    }[] = [];
    for (const [index, { query, ...place }] of needs.entries()) {
      const chosen = await loadBrain(db, place, index + 1);
      searched.push({
        chosen,
        ranked: await rankNotes(
          db,
          vectors[index],
          chosen?.scope ?? null,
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
    // outside it. A note that also serves an open need shows them. Otherwise
    // the first need it serves decides.
    const scopes = new Map<Scope | null, string[]>();
    for (const { note, needs } of shared) {
      const served = needs.map((need) => searched[need - 1].chosen);
      const scope = served.includes(null) ? null : served[0]!.scope;
      scopes.set(scope, [...(scopes.get(scope) ?? []), note.id]);
    }
    const evidence = new Map<string, Evidence>();
    for (const [scope, ids] of scopes)
      for (const [id, found] of await loadResultEvidence(db, ids, scope))
        evidence.set(id, found);

    const chosen = searched.flatMap(({ chosen }) => (chosen ? [chosen] : []));
    const route = {
      mode: 'automatic' as const,
      reason: `Searched ${needs.length} needs in one call, ${chosen.length} of them in a chosen brain.`,
    };
    const notes = shared.map(({ note, needs }, index) => ({
      ...note,
      ...evidence.get(note.id)!,
      rank: index + 1,
      route_reason: route.reason,
      needs,
    }));
    const { wholeLibrary, scopedTokens } = await loadTokenBaselines(db, [
      ...chosen.map(({ scope }) => scope),
      ...contributing(notes),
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
      needs: searched.map(({ chosen }) => ({ brain: chosen?.brain ?? null })),
      notes,
      proof,
    };
  });
}

const contributing = (notes: readonly { brain_id: string }[]): Scope[] =>
  [...new Set(notes.map(({ brain_id }) => brain_id))].map((id) => ({
    layer: 'automatic',
    id,
  }));

async function runSearch(
  { query, brain_id, main_brain, k = 5 }: SearchInput,
  {
    pool,
    embed = defaultEmbed,
    readOnly = false,
  }: SearchRuntime & {
    readOnly?: boolean;
  },
) {
  checkNeed({ query, brain_id, main_brain });
  if (!Number.isInteger(k) || k < 1 || k > 20)
    throw new RangeError('k must be an integer from 1 to 20.');
  const vector = JSON.stringify(await embed(query));
  return withSearch(pool, readOnly, async (db) => {
    const chosen = await loadBrain(db, { brain_id, main_brain });
    const brain = chosen?.brain ?? null;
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
            chosen?.scope ?? null,
            query,
            k,
            route.reason,
          );
    const { wholeLibrary, scopedTokens } = await loadTokenBaselines(
      db,
      chosen ? [chosen.scope] : contributing(notes),
    );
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
  scope: Scope | null,
  query: string,
  k: number,
) {
  return rerankCandidates(
    query,
    await fetchCandidates(db, vector, scope, k),
    k,
  );
}

async function loadRankedNotes(
  db: PoolClient,
  vector: string,
  scope: Scope | null,
  query: string,
  k: number,
  reason: string,
) {
  const ranked = await rankNotes(db, vector, scope, query, k);
  const evidence = await loadResultEvidence(
    db,
    ranked.map((note) => note.id),
    scope,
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
