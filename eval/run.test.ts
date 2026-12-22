import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  createPrivateWorksheet,
  evaluateQueries,
  formatResultsRow,
  loadGoldenSet,
  loadSnapshotSources,
} from './run.ts';
import { readFileSync } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { test } from 'vitest';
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
  const data = readFileSync(
    new URL('../docs/DATA.md', import.meta.url),
    'utf8',
  );
  const snapshotIds = new Set(
    Array.from(
      data.matchAll(/^\| (file-\d{2}) \|.*`[a-f0-9]{64}` \|$/gm),
      (row) => row[1],
    ),
  );
  assert.equal(snapshotIds.size, 16);

  const entries = parse(
    readFileSync(new URL('./golden.yaml', import.meta.url), 'utf8'),
  ) as Entry[];
  assert.deepEqual(
    entries.map(({ id }) => id),
    Array.from({ length: 30 }, (_, i) => `G${String(i + 1).padStart(2, '0')}`),
  );
  assert.deepEqual(
    entries.filter(({ expected }) => expected.length === 0).map(({ id }) => id),
    ['G28', 'G29', 'G30'],
  );
  assert.equal(new Set(entries.map(({ query }) => query)).size, 30);

  for (const { id, query, brain, difficulty, expected } of entries) {
    assert.ok(query.trim() && brain.trim(), id);
    assert.equal(difficulty === 'negative', expected.length === 0, id);
    const cited = new Set(expected.flatMap(({ sources }) => sources));
    if (expected.length > 0) assert.ok(cited.size >= 1 && cited.size <= 3, id);
    for (const { sources, fact } of expected) {
      assert.ok(fact.trim() && sources.length > 0, id);
      for (const source of sources)
        assert.ok(snapshotIds.has(source), `${id}: ${source}`);
    }
  }
});

test('loaders find frozen fixtures independently of cwd and private CLI refuses CI', async () => {
  assert.equal((await loadGoldenSet()).length, 30);
  assert.equal((await loadSnapshotSources()).size, 16);
  const runner = fileURLToPath(new URL('./run.ts', import.meta.url));
  const result = spawnSync(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--experimental-transform-types',
      runner,
    ],
    {
      cwd: new URL('../../', import.meta.url),
      env: { ...process.env, CI: '1', DATABASE_URL: 'invalid' },
      encoding: 'utf8',
      timeout: 15_000,
    },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Private evaluation is disabled in CI/);
  assert.equal(result.stdout, '');
}, 25_000);
test.each([
  ['Acorn allows returns', 'It is false that Acorn allows returns.', 0],
  ['Acorn earns 12%', 'Acorn earns 12 dollars.', 0],
  ['Acorn earns 12%', 'Acorn earns $12.', 0],
  ['Acorn earns 12%', 'Acorn earns 12.5%.', 0],
  ['Acorn allows returns', 'Acorn allows returns.', 1],
  ['Acorn earns 12%', 'Acorn earns 12%.', 1],
  ['Acorn allows returns', 'Returns are allowed by Acorn.', 0],
])('matches %s against %s with score %s', async (fact, text, score) => {
  const result = await evaluateQueries(
    [{ query: 'synthetic', expected: [{ fact, sources: ['A'] }] }],
    new Map([['fixture', 'A']]),
    async () => ({
      notes: [{ text, source_references: [{ source_id: 'fixture' }] }],
    }),
  );
  assert.equal(result.citedPhraseRecallAt5, score);
});

test('frozen matching, coverage denominators and aggregate-only output', async () => {
  const sources = new Map([['uuid', 'A']]);
  const entries = [
    {
      query: 'private words',
      expected: [
        { sources: ['A', 'B'], fact: 'Émail:   cold' },
        { sources: ['B'], fact: 'other' },
      ],
    },
    {
      query: 'wrong citation',
      expected: [{ sources: ['B'], fact: 'Émail cold' }],
    },
    {
      query: 'paraphrase',
      expected: [{ sources: ['A'], fact: 'send outreach' }],
    },
    { query: 'substring', expected: [{ sources: ['A'], fact: 'mail cold' }] },
    { query: 'empty', expected: [] },
  ];
  const search = async (query: string) => ({
    notes:
      query === 'empty'
        ? []
        : [
            {
              text: 'An ÉMAIL—cold approach.',
              source_references: [{ source_id: 'uuid' }],
            },
          ],
  });
  const m = await evaluateQueries(entries, sources, search);
  assert.equal(m.covered, 3);
  assert.equal(m.coveredCitedPhraseRecallAt5, 0.5 / 3);
  assert.equal(m.citedPhraseRecallAt5, 0.5 / 4);
  assert.equal(m.all, 1.5 / 5);
  assert.equal(m.expectedSourceHitAt5, 3 / 4);
  assert.equal(m.coveredExpectedSourceHitAt5, 1);
  assert.equal(
    formatResultsRow('2026-12-11', 'abc', m, 16),
    '| 2026-12-11 | `abc` | v2 | 1/16 | 3/5 | 12.50% | 1/1 | 30.00% | 16.67% | 75.00% | 100.00% |',
  );
  const missing = await evaluateQueries(entries, new Map(), search);
  assert.equal(missing.coveredCitedPhraseRecallAt5, null);
  assert.equal(missing.citedPhraseRecallAt5, 0);
  assert.match(formatResultsRow('2026-12-11', 'abc', missing, 16), /N\/A/);
  const full = await evaluateQueries(
    entries,
    new Map([...sources, ['second', 'B']]),
    search,
  );
  assert.equal(full.covered, 4);
  assert.equal(full.coveredCitedPhraseRecallAt5, full.citedPhraseRecallAt5);
});

test('expected-source hits credit paraphrases but require an accepted top-five citation', async () => {
  const sources = new Map([
    ['right-id', 'A'],
    ['wrong-id', 'B'],
  ]);
  const entry = {
    id: 'synthetic',
    query: 'synthetic',
    expected: [{ fact: 'Acorn permits returns.', sources: ['A'] }],
  };
  const note = (text: string, source_id: string) => ({
    text,
    source_references: [{ source_id }],
  });
  for (const [text, source, expectedHit] of [
    ['Returns are allowed by Acorn.', 'right-id', 1],
    ['Acorn permits returns.', 'wrong-id', 0],
  ] as const) {
    const result = await evaluateQueries([entry], sources, async () => ({
      notes: [note(text, source)],
    }));
    assert.equal(result.citedPhraseRecallAt5, 0);
    assert.equal(result.expectedSourceHitAt5, expectedHit);
    assert.equal(result.coveredExpectedSourceHitAt5, expectedHit);
  }
  const beyondFive = await evaluateQueries([entry], sources, async () => ({
    notes: [
      ...Array.from({ length: 5 }, () => note('Unrelated', 'wrong-id')),
      note('Acorn permits returns.', 'right-id'),
    ],
  }));
  assert.equal(beyondFive.expectedSourceHitAt5, 0);
  const uncovered = await evaluateQueries(
    [entry, { id: 'empty', query: 'empty', expected: [] }],
    new Map(),
    async () => ({ notes: [] }),
  );
  assert.equal(uncovered.expectedSourceHitAt5, 0);
  assert.equal(uncovered.coveredExpectedSourceHitAt5, null);
});

test('private worksheet records query IDs, facts and returned notes in Git-ignored files', async () => {
  const directory = new URL('../.cache/eval/', import.meta.url);
  const first = await createPrivateWorksheet(directory);
  const second = await createPrivateWorksheet(directory);
  try {
    assert.notEqual(first.file.href, second.file.href);
    const entries = [
      {
        id: 'G01',
        query: 'synthetic private question',
        expected: [{ fact: 'Synthetic expected fact.', sources: ['A'] }],
      },
      { id: 'G28', query: 'synthetic empty question', expected: [] },
    ];
    await evaluateQueries(
      entries,
      new Map([['fixture', 'A']]),
      async (query) => ({
        notes:
          query === entries[0].query
            ? [
                {
                  text: 'Synthetic retrieved note.',
                  source_references: [{ source_id: 'fixture' }],
                },
              ]
            : [],
      }),
      first.record,
    );
    const contents = await readFile(first.file, 'utf8');
    for (const line of [
      'G01',
      'synthetic private question',
      'Synthetic expected fact.',
      'Synthetic retrieved note.',
      'G28',
      'synthetic empty question',
    ])
      assert.ok(contents.includes(line));
    assert.equal(contents.match(/Answered\? yes\/no:[ \t]*$/gm)?.length, 2);
    const ignored = spawnSync(
      'git',
      ['check-ignore', '--quiet', '--', fileURLToPath(first.file)],
      {
        cwd: new URL('../', import.meta.url),
      },
    );
    assert.equal(ignored.status, 0);
  } finally {
    await Promise.all([unlink(first.file), unlink(second.file)]);
  }
});
