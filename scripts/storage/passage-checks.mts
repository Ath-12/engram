import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Client, Pool } from 'pg';
import { compareOnLibrary } from '../../eval/compact-search/private.ts';
import { runPrivateCheck } from '../../eval/source-reading/private.ts';
import {
  addMemory,
  ingestSource,
  PassageError,
  readSourcePassage,
  retireSource,
} from '../../packages/core/src/index.ts';
import type { ImportProvider } from '../../packages/core/src/index.ts';

const vector = Array.from({ length: 384 }, (_, i) => (i ? 0 : 1));
const embed = async () => vector;
const claim = (name: string) => `Synthetic ${name} hire costs 40 per day.`;

const provider: ImportProvider = {
  destinations: ['fixture'],
  attempts: 0,
  async warmLocalProviders() {},
  async generate(request) {
    const name = /Synthetic (\S+) hire/u.exec(request.messages[1].content)![1];
    return {
      value: request.validate([
        { text: claim(name), supportingQuote: claim(name) },
      ]),
      provider: 'fixture',
      model: 'fake',
    };
  },
};

/** Checks which notes may open their original, against real provenance rows. */
export async function verifySourcePassages(pool: Pool, owner: Client) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/passage-', import.meta.url)),
  );
  const add = async (name: string) => {
    await writeFile(
      join(root, `${name}.txt`),
      `Intro for ${name}.\n\n${claim(name)} In winter it is free.\n`,
    );
    const { sourceId } = await ingestSource(
      { sourceKey: name, relativePath: `${name}.txt`, importRoot: root },
      { pool, embed, createProvider: () => provider },
    );
    const { rows } = await owner.query<{ note_id: string; chunk_id: string }>(
      'SELECT note_id,chunk_id FROM engram.note_provenance WHERE source_id=$1',
      [sourceId],
    );
    assert.equal(rows.length, 1);
    return { sourceId, noteId: rows[0].note_id, chunkId: rows[0].chunk_id };
  };
  const open = (noteId: string, sourceId?: string, chunkId?: string) =>
    readSourcePassage(
      { noteId, sourceId, chunkId, importRoot: root },
      { pool },
    );
  const fails = (attempt: Promise<unknown>, code: string) =>
    assert.rejects(
      attempt,
      (error: unknown) => error instanceof PassageError && error.code === code,
    );
  try {
    const bike = await add('bike');
    const van = await add('van');
    const passage = await open(bike.noteId);
    assert.ok(passage.untrusted_text.includes('In winter it is free.'));
    assert.equal(passage.source_id, bike.sourceId);
    assert.equal(passage.chunk_id, bike.chunkId);

    // The private check shows counts only and writes the texts to hidden files.
    const output = pathToFileURL(join(root, 'worksheet') + sep);
    const printed: string[] = [];
    const sha = async (name: string) =>
      createHash('sha256')
        .update(await readFile(join(root, `${name}.txt`)))
        .digest('hex');
    const run = await runPrivateCheck(
      {
        entries: [
          {
            id: 'T01',
            query: 'what does bike hire cost?',
            expected: [{ fact: claim('bike'), sources: ['file-01'] }],
          },
          { id: 'T02', query: 'what does a tandem cost?', expected: [] },
        ],
        hashes: new Map([
          [await sha('bike'), 'file-01'],
          ['0'.repeat(64), 'file-02'],
        ]),
        importRoot: root,
        output,
      },
      { pool, embed, print: (line) => printed.push(line) },
    );
    const sheet = await readFile(
      new URL(`worksheet-${run}.md`, output),
      'utf8',
    );
    assert.ok(sheet.includes(claim('bike')) && !sheet.includes(claim('van')));
    assert.equal(sheet.match(/^### Text /gmu)?.length, 4);
    assert.ok(!/A20|T02/u.test(sheet));
    const key = JSON.parse(
      await readFile(new URL(`worksheet-${run}-key.json`, output), 'utf8'),
    ) as Record<string, string[]>;
    assert.deepEqual([...key.T01].sort(), ['A20', 'A5', 'B', 'C']);
    const screen = printed.join('\n');
    assert.match(screen, /^Files used: 1 of 2/mu);
    assert.match(screen, /^B \| 1 \| 1 \| \d+ \| \d+$/mu);
    assert.ok(!screen.includes('bike') && !screen.includes('hire'));

    // The comparison of reply sizes uses the real search and prints counts only.
    const counts: string[] = [];
    await compareOnLibrary(
      {
        entries: [
          {
            id: 'T01',
            query: 'what does bike hire cost?',
            expected: [{ fact: claim('bike'), sources: ['file-01'] }],
          },
          {
            id: 'T02',
            query: 'what do bike and tandem hire cost?',
            expected: [
              { fact: claim('bike'), sources: ['file-01'] },
              { fact: claim('tandem'), sources: ['file-02'] },
            ],
          },
          { id: 'T03', query: 'what does a tandem cost?', expected: [] },
        ],
        hashes: new Map([
          [await sha('bike'), 'file-01'],
          ['0'.repeat(64), 'file-02'],
        ]),
      },
      { pool, embed, print: (line) => counts.push(line) },
    );
    const table = counts.join('\n');
    assert.match(table, /^Questions: 2\. Files present for 1\.$/mu);
    for (const method of ['S5', 'S10', 'D10'])
      assert.match(
        table,
        new RegExp(`^${method} \\| 2 \\| 1 \\| \\d+ \\| \\d+$`, 'mu'),
      );
    assert.match(table, /^S5, earlier format \| 2 \| 1 \| \d+ \| \d+$/mu);
    assert.ok(!/bike|hire|tandem|\.txt|T0\d/u.test(table));
    assert.equal(
      (await owner.query('SELECT FROM engram.retrieval_logs')).rowCount,
      0,
    );

    // One note backed by two files: each can be opened by its own ID.
    await owner.query(
      `INSERT INTO engram.note_provenance (note_id,source_id,chunk_id,span_start_byte,span_end_byte)
       SELECT $1,source_id,chunk_id,span_start_byte,span_end_byte
       FROM engram.note_provenance WHERE note_id=$2`,
      [bike.noteId, van.noteId],
    );
    const text = async (source?: string, chunk?: string) =>
      (await open(bike.noteId, source, chunk)).untrusted_text;
    assert.match(await text(bike.sourceId), /Intro for bike/u);
    assert.match(await text(van.sourceId), /Intro for van/u);
    assert.match(await text(undefined, van.chunkId), /Intro for van/u);
    await fails(open(bike.noteId, bike.sourceId, van.chunkId), 'unknown_id');
    await fails(open(van.noteId, bike.sourceId), 'unknown_id');

    // Search withdraws a note once any cited file is retired, so opening does too.
    await retireSource(
      { sourceId: van.sourceId, reason: 'Synthetic retirement.' },
      { pool },
    );
    await fails(open(van.noteId), 'unknown_id');
    await fails(open(bike.noteId), 'unknown_id');
    await fails(open(bike.noteId, bike.sourceId), 'unknown_id');

    const manual = await addMemory(
      {
        text: 'Keep the spare key at the depot.',
        sourceLabel: 'Typed by hand',
        requestId: 'passage-manual',
      },
      { pool, embed },
    );
    await fails(open(manual.note_id), 'no_original_file');
    console.log('Source passage checks passed.');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
