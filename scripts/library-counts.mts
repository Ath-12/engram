// Prints how much of the library is in Devanagari, the script of Hindi.
// It only reads, and prints counts: never note text or file names.
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { withBrainRead } from '../packages/core/src/brains.ts';
import { embeddingModel } from '../packages/core/src/embed.node.ts';
import { describeFailure } from '../packages/core/src/failure.ts';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';

// Without the two full stops U+0964 and U+0965, which Bengali and other
// scripts also use.
const devanagari = String.raw`[\u0900-\u0963\u0966-\u097F\uA8E0-\uA8FF]`;

export function countLibrary(pool: Pool) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<Record<string, number>>(
      `WITH notes AS (
         SELECT n.text ~ $1 AS hindi FROM engram.memory_notes n
         WHERE EXISTS (SELECT FROM engram.eligible_note_vectors v
           WHERE v.note_id=n.id AND v.model_id=$2 AND v.model_revision=$3 AND v.pooling=$4)
       ), files AS (
         SELECT s.display_label ~ $1 OR EXISTS (
             SELECT FROM engram.chunks c WHERE c.source_id=s.id AND c.heading ~ $1
           ) AS named,
           EXISTS (
             SELECT FROM engram.note_provenance p
             JOIN engram.memory_notes n ON n.id=p.note_id
             WHERE p.source_id=s.id AND n.text ~ $1
           ) AS noted
         FROM engram.sources s
         WHERE s.ingest_state='published'
           AND NOT EXISTS (SELECT FROM engram.source_retirements r WHERE r.source_id=s.id)
           AND NOT EXISTS (SELECT FROM engram.manual_requests m WHERE m.source_id=s.id)
       )
       SELECT (SELECT count(*)::int FROM notes) AS notes,
         (SELECT count(*)::int FROM notes WHERE hindi) AS hindi_notes,
         count(*)::int AS files,
         (count(*) FILTER (WHERE named OR noted))::int AS hindi_files,
         (count(*) FILTER (WHERE named))::int AS named,
         (count(*) FILTER (WHERE noted))::int AS noted
       FROM files`,
      [
        devanagari,
        embeddingModel.id,
        embeddingModel.revision,
        embeddingModel.pooling,
      ],
    );
    return rows[0];
  });
}

async function main() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.error('Set DATABASE_URL first.');
    process.exitCode = 1;
    return;
  }
  let pool: Pool | undefined;
  try {
    pool = createIngestPool(process.env);
    const counts = await countLibrary(pool);
    console.log(
      [
        `Searchable notes: ${counts.notes}`,
        `Notes with Devanagari: ${counts.hindi_notes}`,
        `Files: ${counts.files}`,
        `Files that look Hindi: at least ${counts.hindi_files}`,
        `  by name or heading: ${counts.named}`,
        `  by notes: ${counts.noted}`,
        'The original text is not saved. A Hindi file with English notes, name and headings is not counted.',
      ].join('\n'),
    );
  } catch (error) {
    console.error(`Could not count. ${describeFailure(error)}`);
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
