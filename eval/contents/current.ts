import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import { rerankCandidates } from '../../packages/core/src/search.ts';
import type { Note } from './fixture.ts';

export async function prepare(notes: Note[]) {
  const embed = createLocalEmbedder();
  const vectors = new Map<string, number[]>();
  for (const n of notes) vectors.set(n.id, await embed(n.text));
  return async (query: string, scope: Note[]) => {
    if (!scope.length) return [];
    const q = await embed(query);
    const candidates = [];
    for (const n of scope) {
      const v = vectors.get(n.id)!;
      let similarity = 0;
      for (let i = 0; i < q.length; i++) similarity += q[i] * v[i];
      if (similarity > 0.3) candidates.push({ ...n, similarity });
    }
    return rerankCandidates(query, candidates, 5);
  };
}
