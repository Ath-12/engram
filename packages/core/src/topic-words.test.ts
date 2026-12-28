import { test, expect } from 'vitest';
import { topicWords } from './topic-words.ts';
test('legacy names use distinctive words without paths, labels or collisions', () => {
  const rows = ['Brain deadbeef', 'Topic abcd1234', 'Curated'].map((name) => ({
    name,
    labels: ['Protected.md'],
    text:
      name === 'Curated'
        ? 'shared notes'
        : 'Agents memory retrieval shared shared Protected path/private.md user@example.org',
  }));
  const names = topicWords(rows, ['Agents, memory, retrieval']);
  expect([...names.values()]).toEqual([
    'Agents, memory, retrieval (2)',
    'Agents, memory, retrieval (3)',
  ]);
  expect(topicWords(rows.reverse(), ['Agents, memory, retrieval'])).toEqual(
    names,
  );
  expect(names.has('Curated')).toBe(false);
});
