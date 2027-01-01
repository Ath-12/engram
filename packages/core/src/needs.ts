export const needLimits = { min: 2, max: 4 } as const;

/**
 * Shares the places of one reply between several ranked lists. The lists take
 * turns, and each adds its best note that is not in the reply yet. A note that
 * another list already added keeps one place and serves both. Needs count
 * from 1.
 */
export function shareNotes<T extends { id: string }>(
  lists: readonly (readonly T[])[],
  k: number,
) {
  const reply = new Map<string, { note: T; needs: number[] }>();
  const waiting = lists.map((list) => list.values());
  let before: number;
  do {
    before = reply.size;
    for (const [index, list] of waiting.entries()) {
      if (reply.size === k) break;
      for (;;) {
        const { value: note, done } = list.next();
        if (done) break;
        const added = reply.get(note.id);
        if (!added) {
          reply.set(note.id, { note, needs: [index + 1] });
          break;
        }
        added.needs.push(index + 1);
      }
    }
  } while (reply.size > before && reply.size < k);
  return [...reply.values()].map(({ note, needs }) => ({
    note,
    needs: needs.sort((a, b) => a - b),
  }));
}
