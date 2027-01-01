import { expect, test, vi } from 'vitest';
import pg from 'pg';
import {
  meaningfulTerms,
  queryTermCoverage,
  rerankCandidates,
  searchMemory,
  searchNeeds,
} from './search.ts';
import { EmbeddingLengthError } from './embed.ts';

test('coverage uses distinct whole meaningful words and retains negation', () => {
  const terms = meaningfulTerms('The COLD cold email — not café');
  expect(queryTermCoverage(terms, 'Cold emails, CAFÉ')).toBe(0.5);
  expect(queryTermCoverage(meaningfulTerms('of the'), 'of the')).toBe(0);
});
test('lexical coverage reranks with fixed weights and stable ID ties', () => {
  const ranked = rerankCandidates(
    'cold email',
    [
      { id: 'c', text: 'unrelated', similarity: 0.9 },
      { id: 'b', text: 'cold email', similarity: 0.8 },
      { id: 'a', text: 'cold email', similarity: 0.8 },
    ],
    2,
  );
  expect(ranked.map((n) => n.id)).toEqual(['a', 'b']);
  expect(ranked[0].rerank_score).toBeCloseTo(0.83);
});
test('omitting a subject reduces the keyword contribution at equal cosine', () => {
  const [named, omitted] = rerankCandidates(
    'Acorn returns',
    [
      { id: 'a', text: 'It allows returns.', similarity: 0.8 },
      { id: 'b', text: 'Acorn allows returns.', similarity: 0.8 },
    ],
    2,
  );
  expect(named.id).toBe('b');
  expect(named.rerank_score - omitted.rerank_score).toBeCloseTo(0.075);
});
test('validates before embedding and propagates local length errors', async () => {
  const pool = new pg.Pool();
  const error = new EmbeddingLengthError(257);
  const embed = vi.fn(async () => {
    throw error;
  });
  for (const k of [0, 21, 1.5, NaN])
    await expect(
      searchMemory({ query: 'q', k }, { pool, embed }),
    ).rejects.toThrow('integer');
  await expect(searchMemory({ query: ' ' }, { pool, embed })).rejects.toThrow(
    'nonempty',
  );
  await expect(
    searchMemory({ query: 'q', brain_id: '' }, { pool, embed }),
  ).rejects.toThrow('brain ID');
  expect(embed).not.toHaveBeenCalled();
  for (const k of [undefined, 1, 20])
    await expect(
      searchMemory({ query: 'task', k }, { pool, embed }),
    ).rejects.toBe(error);
  expect(embed.mock.calls).toHaveLength(3);
  await pool.end();
});
test('checks every need before embedding any of them', async () => {
  const pool = new pg.Pool();
  const embed = vi.fn(async () => []);
  const search = (needs: { query: string; brain_id?: string }[], k = 10) =>
    searchNeeds({ needs, k }, { pool, embed });
  const good = { query: 'q' };
  for (const needs of [[], [good], [good, good, good, good, good]])
    await expect(search(needs)).rejects.toThrow('2 to 4 needs');
  await expect(search([good, { query: ' ' }])).rejects.toThrow('nonempty');
  await expect(
    search([good, { query: 'q', brain_id: 'Venues' }]),
  ).rejects.toThrow('brain ID');
  await expect(search([good, good, good], 2)).rejects.toThrow('k must');
  await expect(search([good, good], 21)).rejects.toThrow('k must');
  expect(embed).not.toHaveBeenCalled();
  await pool.end();
});
