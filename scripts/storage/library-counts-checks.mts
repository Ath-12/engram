import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
import {
  addMemory,
  ingestSource,
  retireSource,
  type ImportProvider,
} from '../../packages/core/src/index.ts';

const vector = Array.from({ length: 384 }, (_, i) => Number(i === 0));
const embed = async () => vector;

// Each made-up file says in its last line which note it gives.
const provider: ImportProvider = {
  destinations: ['fixture'],
  attempts: 0,
  async warmLocalProviders() {},
  async generate(request) {
    const source = JSON.parse(
      request.messages[1].content.split('\n')[1],
    ) as string;
    const quote = source.trim().split('\n').at(-1)!;
    return {
      value: request.validate([{ text: quote, supportingQuote: quote }]),
      provider: 'fixture',
      model: 'fake',
    };
  },
};

function run(databaseUrl: string) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      '--experimental-transform-types',
      '--no-warnings',
      fileURLToPath(new URL('../library-counts.mts', import.meta.url)),
    ],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
    },
  );
  return { status, stdout, stderr };
}

/** Runs the real command on a made-up library with Hindi and English files. */
export async function verifyLibraryCounts(
  pool: Pool,
  owner: Client,
  url: string,
) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/counts-', import.meta.url)),
  );
  const add = async (name: string, text: string) => {
    await writeFile(join(root, name), text);
    return ingestSource(
      { sourceKey: name, relativePath: name, importRoot: root },
      { pool, embed, createProvider: () => provider },
    );
  };
  try {
    await add('plain.md', '# Prices\n\nThe hall costs 40 per hour.\n');
    await add('call.txt', 'हॉल का किराया चालीस है।\n');
    await add('hours.md', '# समय\n\nThe desk opens at nine.\n');
    await add('दाम.md', '# Prices\n\nThe studio costs 20 per hour.\n');
    // A Bengali line can end with the same full stop as a Hindi one.
    await add('bengali.txt', 'হল ভাড়া চল্লিশ।\n');
    const retired = await add('old.txt', 'पुराना दाम तीस है।\n');
    await retireSource(
      { sourceId: retired.sourceId, reason: 'Synthetic retirement.' },
      { pool },
    );
    await addMemory(
      {
        text: 'नमस्ते से शुरू करो।',
        sourceLabel: 'Typed by hand',
        requestId: randomUUID(),
      },
      { pool, embed },
    );
    const logs = async () =>
      (
        await owner.query(
          `SELECT (SELECT count(*) FROM engram.retrieval_logs) AS logs,
             (SELECT count(*) FROM engram.memory_notes) AS notes,
             (SELECT count(*) FROM engram.sources) AS sources`,
        )
      ).rows[0];
    const before = await logs();
    const { status, stdout, stderr } = run(url);
    assert.equal(stderr, '');
    assert.equal(status, 0);
    assert.deepEqual(stdout.trim().split(/\r?\n/u).slice(0, 6), [
      'Searchable notes: 6',
      'Notes with Devanagari: 2',
      'Files: 5',
      'Files that look Hindi: at least 3',
      '  by name or heading: 2',
      '  by notes: 1',
    ]);
    // Counts only: no note, heading or file name.
    assert.doesNotMatch(stdout, /[\u0900-\u09ff]|hall|desk|studio|\.md|\.txt/u);
    assert.deepEqual(await logs(), before, 'The command changes nothing');

    const broken = run('postgresql://engram_app:private-marker@127.0.0.1:1/x');
    assert.equal(broken.status, 1);
    assert.equal(broken.stdout, '');
    assert.match(broken.stderr, /^Could not count\. Database error\./u);
    assert.ok(!broken.stderr.includes('private-marker'));
    assert.equal(run('').stderr.trim(), 'Set DATABASE_URL first.');
    console.log('Library count checks passed.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
