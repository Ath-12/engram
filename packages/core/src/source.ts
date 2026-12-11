import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import {
  chunkSourceText,
  type SourceChunk,
  type SourceFormat,
} from './chunk.ts';
import { countTokens, tokenizerName } from './tokenizer.ts';

export interface PreparedSource {
  sourceKey: string;
  format: SourceFormat;
  contentSha256: string;
  tokenizer: typeof tokenizerName;
  originalTokenCount: number;
  chunks: SourceChunk[];
}

export class SourceInputError extends Error {}

export function prepareSource(
  sourceKey: string,
  format: SourceFormat,
  bytes: Uint8Array,
): PreparedSource {
  if (sourceKey.trim() === '') {
    throw new SourceInputError('Source key must not be blank');
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new SourceInputError('Source is not valid UTF-8', { cause });
  }

  const bomBytes =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const originalTokenCount = countTokens(text);
  return {
    sourceKey,
    format,
    contentSha256: createHash('sha256').update(bytes).digest('hex'),
    tokenizer: tokenizerName,
    originalTokenCount,
    chunks: chunkSourceText(text, format, bomBytes, originalTokenCount),
  };
}

/** Read one caller-selected file. The import entry point must enforce path containment. */
export async function readSourceFile(
  sourceKey: string,
  filePath: string,
): Promise<PreparedSource> {
  return prepareSource(
    sourceKey,
    sourceFormat(filePath),
    await readFile(filePath),
  );
}

export function sourceFormat(filePath: string): SourceFormat {
  const extension = extname(filePath).toLowerCase();
  if (extension !== '.md' && extension !== '.txt') {
    throw new SourceInputError(
      'Unsupported source format. Expected a .md or .txt file.',
    );
  }

  return extension === '.md' ? 'markdown' : 'text';
}
