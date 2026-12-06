import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

type Entry = {
  id: string;
  difficulty: string;
  query: string;
  brain: string;
  expected: { sources: string[]; fact: string }[];
};

test('the golden set uses frozen source IDs and has three unanswerable queries', () => {
  const data = readFileSync(new URL('../docs/DATA.md', import.meta.url), 'utf8');
  const snapshotIds = new Set(Array.from(data.matchAll(/^\| (file-\d{2}) \|.*`[a-f0-9]{64}` \|$/gm), (row) => row[1]));
  assert.equal(snapshotIds.size, 16);

  const entries = parse(readFileSync(new URL('./golden.yaml', import.meta.url), 'utf8')) as Entry[];
  assert.deepEqual(entries.map(({ id }) => id), Array.from({ length: 30 }, (_, i) => `G${String(i + 1).padStart(2, '0')}`));
  assert.deepEqual(entries.filter(({ expected }) => expected.length === 0).map(({ id }) => id), ['G28', 'G29', 'G30']);
  assert.equal(new Set(entries.map(({ query }) => query)).size, 30);

  for (const { id, query, brain, difficulty, expected } of entries) {
    assert.ok(query.trim() && brain.trim(), id);
    assert.equal(difficulty === 'negative', expected.length === 0, id);
    const cited = new Set(expected.flatMap(({ sources }) => sources));
    if (expected.length > 0) assert.ok(cited.size >= 1 && cited.size <= 3, id);
    for (const { sources, fact } of expected) {
      assert.ok(fact.trim() && sources.length > 0, id);
      for (const source of sources) assert.ok(snapshotIds.has(source), `${id}: ${source}`);
    }
  }
});

test('the runner loads the fixture even when launched outside the repository root', () => {
  const runner = fileURLToPath(new URL('./run.ts', import.meta.url));
  const output = execFileSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', '--experimental-strip-types', runner,
  ], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' });
  assert.equal(output.trim(), 'not implemented');
});
