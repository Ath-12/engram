// Downloads the pinned public documents, checks their hashes and builds the
// flat transcripts. Run from the repository root.
import { mkdirSync, writeFileSync } from 'node:fs';
import { toTranscript } from './flatten.ts';
import { downloads, publicSources, sha256 } from './library.ts';

mkdirSync(downloads, { recursive: true });
for (const source of publicSources) {
  const response = await fetch(source.url);
  if (!response.ok)
    throw new Error(`${source.id}: download failed (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== source.downloadSha256)
    throw new Error(`${source.id}: the download does not match its hash.`);
  const transcript = source.kind === 'transcript';
  const built = transcript
    ? Buffer.from(toTranscript(bytes.toString('utf8')))
    : bytes;
  if (sha256(built) !== source.fileSha256)
    throw new Error(`${source.id}: the built file does not match its hash.`);
  writeFileSync(
    new URL(source.id + (transcript ? '.txt' : '.md'), downloads),
    built,
  );
  console.log(source.id, source.kind, source.label);
}
