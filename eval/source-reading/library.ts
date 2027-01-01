import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  prepareSource,
  type PreparedSource,
} from '../../packages/core/src/source.ts';

export type SetName = 'tuning' | 'holdout';
export type FileKind = 'structured' | 'transcript' | 'short';
export interface PublicSource {
  id: string;
  set: SetName;
  kind: 'structured' | 'transcript';
  label: string;
  url: string;
  licence: string;
  downloadSha256: string;
  fileSha256: string;
}
export interface LibraryFile {
  id: string;
  kind: FileKind;
  label: string;
  text: string;
  source: PreparedSource;
}

const here = (path: string) => new URL(path, import.meta.url);
// Public text stays out of Git. The build script puts it here.
export const downloads = new URL(
  '../../.cache/source-reading/files/',
  import.meta.url,
);
export const publicSources = JSON.parse(
  readFileSync(here('sources.json'), 'utf8'),
) as PublicSource[];
export const sha256 = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

export function readSetName(value: string | undefined): SetName {
  if (value !== 'tuning' && value !== 'holdout')
    throw new Error('Choose tuning or holdout.');
  return value;
}

export function loadLibrary(set: SetName): LibraryFile[] {
  const file = (
    id: string,
    kind: FileKind,
    label: string,
    bytes: Buffer,
  ): LibraryFile => ({
    id,
    kind,
    label,
    text: bytes.toString('utf8'),
    source: prepareSource(
      id,
      kind === 'transcript' ? 'text' : 'markdown',
      bytes,
    ),
  });
  const long = publicSources
    .filter((source) => source.set === set)
    .map(({ id, kind, label, fileSha256 }) => {
      const path = new URL(
        id + (kind === 'transcript' ? '.txt' : '.md'),
        downloads,
      );
      if (!existsSync(path)) throw new Error('Run build.ts first.');
      const bytes = readFileSync(path);
      if (sha256(bytes) !== fileSha256)
        throw new Error(`${id} does not match its frozen hash.`);
      return file(id, kind, label, bytes);
    });
  const folder = here(`${set}/short/`);
  const short = readdirSync(folder)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name, index) =>
      file(
        `${set === 'tuning' ? 'T' : 'H'}S${String(index + 1).padStart(2, '0')}`,
        'short',
        name,
        // Git may check text out with CRLF. Hashes and offsets use LF.
        Buffer.from(
          readFileSync(new URL(name, folder), 'utf8').replaceAll('\r\n', '\n'),
        ),
      ),
    );
  return [...long, ...short];
}
