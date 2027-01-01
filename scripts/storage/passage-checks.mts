import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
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
