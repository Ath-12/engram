import { test, expect } from 'vitest';
import { questions, notes } from './search-fixture.ts';
test('fixed synthetic split has distinct source groups and scored answers', () => {
  expect(new Set(notes.map((n) => n.id)).size).toBe(285);
  expect(new Set(questions.map((q) => q.query)).size).toBe(75);
  for (const split of ['tune', 'holdout']) {
    const set = questions.filter((q) => q.split === split);
    expect(set.filter((q) => !q.source)).toHaveLength(
      split === 'tune' ? 10 : 5,
    );
    for (const { source } of set)
      if (source) {
        expect(notes.filter((n) => n.source === source)).toHaveLength(1);
        expect(
          questions.some((q) => q.split !== split && q.source === source),
        ).toBe(false);
      }
  }
});
