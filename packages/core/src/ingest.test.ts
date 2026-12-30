import { expect, test, vi } from 'vitest';
import { mkdir, mkdtemp, open, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIngestPool } from './ingest-store.ts';
import { IngestError, readImportSource, resolveImportPath } from './ingest.ts';
import { LlmProviderError } from './provider.ts';
import {
  ImportFileVerificationError,
  windowsOpenedFilePath,
} from './open-file-path.ts';
import {
  formatImportError,
  formatNoteOutcome,
  runIngestCli,
} from '../../../scripts/ingest.mts';

vi.mock(import('node:fs/promises'), async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, open: vi.fn(fs.open) };
});

const cache = fileURLToPath(new URL('../../../.cache/', import.meta.url));
const outsideRoot =
  'The selected file is outside ENGRAM_IMPORT_ROOT. Use a relative path inside it.';

test('runtime requires the app connection even when a migration URL exists', () => {
  expect(() =>
    createIngestPool({ DATABASE_URL_DIRECT: 'postgres://unused' }),
  ).toThrow('DATABASE_URL is required');
});
test('uses PowerShell 7 when it verifies the file handle', async () => {
  const readPath = vi.fn().mockResolvedValue('\\\\?\\E:\\imports\\note.txt');
  await expect(windowsOpenedFilePath(4, readPath)).resolves.toBe(
    'E:\\imports\\note.txt',
  );
  expect(readPath.mock.calls).toEqual([['pwsh.exe', 4]]);
});

test('uses Windows PowerShell when PowerShell 7 is unavailable', async () => {
  const readPath = vi
    .fn()
    .mockRejectedValueOnce(
      Object.assign(new Error('not found'), { code: 'ENOENT' }),
    )
    .mockResolvedValueOnce('\\\\?\\UNC\\server\\imports\\note.txt');
  await expect(windowsOpenedFilePath(4, readPath)).resolves.toBe(
    '\\\\server\\imports\\note.txt',
  );
  expect(readPath.mock.calls).toEqual([
    ['pwsh.exe', 4],
    ['powershell.exe', 4],
  ]);
});

test('fails clearly when neither shell verifies the handle', async () => {
  const readPath = vi
    .fn()
    .mockResolvedValueOnce('')
    .mockRejectedValueOnce(new Error('blocked'));
  const result = windowsOpenedFilePath(4, readPath);
  await expect(result).rejects.toBeInstanceOf(ImportFileVerificationError);
  await expect(result).rejects.toThrow(
    'PowerShell 7 (pwsh.exe) or Windows PowerShell 5.1 (powershell.exe)',
  );
  expect(readPath.mock.calls).toEqual([
    ['pwsh.exe', 4],
    ['powershell.exe', 4],
  ]);
});
test('resolves an in-root file and rejects absolute, traversal and symlink escapes', async () => {
  await mkdir(cache, { recursive: true });
  const dir = await mkdtemp(join(cache, 'containment-'));
  try {
    const root = join(dir, 'import'),
      outside = join(dir, 'outside');
    await mkdir(root);
    await mkdir(outside);
    await writeFile(join(root, 'ok.md'), 'Safe');
    await writeFile(join(outside, 'private.md'), 'Fixture');
    await mkdir(join(root, 'directory.md'));
    await symlink(outside, join(root, 'link'), 'junction');
    expect(await resolveImportPath(root, 'ok.md')).toBe(join(root, 'ok.md'));
    const input = {
      importRoot: root,
      sourceKey: 'fixture',
      relativePath: 'ok.md',
    };
    expect((await readImportSource(input)).chunks[0].text).toBe('Safe');
    await expect(
      readImportSource({ ...input, relativePath: 'directory.md' }).catch(
        formatImportError,
      ),
    ).resolves.toBe('Select a regular import file.');
    await expect(
      readImportSource({ ...input, relativePath: 'missing.md' }).catch(
        formatImportError,
      ),
    ).resolves.toBe('The selected import file does not exist.');
    for (const path of [
      join(outside, 'private.md'),
      '../outside/private.md',
      '../outside/missing.md',
      'link/private.md',
    ]) {
      await expect(resolveImportPath(root, path)).rejects.toThrow();
      await expect(
        readImportSource({ ...input, relativePath: path }).catch(
          formatImportError,
        ),
      ).resolves.toBe(outsideRoot);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects an absolute path to an existing in-root file', async () => {
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(join(cache, 'import-absolute-'));
  try {
    const path = join(root, 'note.md');
    await writeFile(path, 'In-root fixture');
    await expect(resolveImportPath(root, path)).rejects.toThrow(outsideRoot);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects an out-of-root handle after checking a valid in-root path', async () => {
  await mkdir(cache, { recursive: true });
  const dir = await mkdtemp(join(cache, 'import-swap-'));
  try {
    const root = join(dir, 'import');
    const outside = join(dir, 'outside.md');
    await mkdir(root);
    await writeFile(join(root, 'note.md'), 'In-root fixture');
    await writeFile(outside, 'Out-of-root fixture');
    const opened = await open(outside, 'r');
    try {
      const read = vi.spyOn(opened, 'readFile');
      // Simulate the target changing at open time while using a real OS handle.
      vi.mocked(open).mockResolvedValueOnce(opened);
      await expect(
        readImportSource({
          importRoot: root,
          sourceKey: 'fixture',
          relativePath: 'note.md',
        }),
      ).rejects.toThrow(outsideRoot);
      expect(read).not.toHaveBeenCalled();
    } finally {
      vi.mocked(open).mockReset();
      await opened.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each([
  { args: [] },
  { args: ['--wrong-flag', 'synthetic-secret', 'file.md'] },
  { args: ['--source-key', ' ', 'file.md'] },
  { args: ['--source-key', 'fixture', 'file.md', 'extra'] },
])('prints safe usage for invalid CLI arguments (%j)', async ({ args }) => {
  await expect(runIngestCli(args, {}).catch(formatImportError)).resolves.toBe(
    'Usage: pnpm ingest --source-key <key> <relative-path>.',
  );
});

test('prints a specific message for missing import root configuration', async () => {
  await expect(
    runIngestCli(['--source-key', 'fixture', 'file.md'], {}).catch(
      formatImportError,
    ),
  ).resolves.toBe('Set ENGRAM_IMPORT_ROOT to an accessible import directory.');
  expect(formatImportError(new Error('synthetic-secret'))).toBe(
    'Import failed. Unexpected error.',
  );
});
test('checks the database setting and embedding model before an import starts', async () => {
  const args = ['--source-key', 'fixture', 'file.md'];
  const env = {
    ENGRAM_IMPORT_ROOT: 'unused',
    LLM_PROVIDERS: 'ollama',
    OLLAMA_BASE_URL: 'http://127.0.0.1',
    OLLAMA_MODEL: 'test',
  };
  const write = vi.fn();
  const run = vi.fn();
  const start = (extra: object) =>
    runIngestCli(args, { ...env, ...extra }, write, run).catch(
      formatImportError,
    );
  await expect(start({})).resolves.toBe(
    'Set DATABASE_URL to the Engram app connection.',
  );
  await expect(
    start({ DATABASE_URL: 'postgres://127.0.0.1:1/x' }),
  ).resolves.toBe(
    'Import failed. Embedding error: MODEL_CACHE_DIR must be set to an absolute directory path.',
  );
  expect(write).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});
test('names a safe category for an interrupted import', () => {
  const cause = Object.assign(new Error('synthetic-secret'), {
    code: 'ECONNREFUSED',
  });
  expect(
    formatImportError(new IngestError('fixture', true, 'Stopped.', { cause })),
  ).toBe(
    'Source fixture: Stopped. Database error. Check DATABASE_URL, the connection and that migrations are applied. Retryable: true.',
  );
});
test('names the provider limit that stopped an import', () => {
  const cause = new LlmProviderError('providers_exhausted', 'Stopped.', false, [
    { provider: 'groq', status: 429 },
  ]);
  const error = new IngestError('fixture', true, 'Stopped.', { cause });
  expect(formatImportError(error)).toBe(
    'Source fixture: Stopped. Cause: Groq limit (429). Retryable: true.',
  );
});
test.each([false, true])(
  'prints effective destinations before import and safe counts after it (local-only %s)',
  async (local) => {
    const events: string[] = [];
    await runIngestCli(
      ['--source-key', 'fixture', 'safe.md'],
      {
        ENGRAM_IMPORT_ROOT: 'unused',
        LLM_PROVIDERS: 'groq,ollama',
        GROQ_BASE_URL: 'https://example.invalid',
        GROQ_MODEL: 'test',
        OLLAMA_BASE_URL: 'http://127.0.0.1',
        OLLAMA_MODEL: 'test',
        LLM_LOCAL_ONLY: String(local),
        DATABASE_URL: local
          ? 'postgres://localhost/test'
          : 'postgres://user:fixture-secret@db.neon.tech/test',
      },
      (line) => events.push(line),
      async () => {
        events.push('import');
        return {
          sourceId: 'id',
          status: 'complete',
          completedChunks: 4,
          noteCount: 3,
          originalTokens: 500,
          providerCalls: 7,
          flaggedChunks: local ? 0 : 2,
          keptNotes: 3,
          droppedNotes: (local
            ? {}
            : { clutter: 1, quote_not_found: 2 }) as Record<string, number>,
          unusableAnswers: local ? 0 : 1,
          reused: false,
        };
      },
      async () => async () => [1],
    );
    expect(events[0]).toContain('ollama');
    expect(events[0].includes('groq')).toBe(!local);
    expect(events[0].includes('Neon')).toBe(!local);
    expect(events.join(' ')).not.toContain('fixture-secret');
    expect(events[1]).toBe('import');
    expect(events[2]).toContain(
      'chunks 4 | notes 3 | original tokens 500 | provider calls this run 7 | flagged chunks ' +
        (local ? 0 : 2),
    );
    expect(events.slice(3)).toEqual(
      local
        ? ['Notes this run | kept 3 | dropped 0']
        : [
            'Notes this run | kept 3 | dropped 3 | quote_not_found 2 | clutter 1 | chunks without a usable answer 1',
            'Flagged passages were not retried after checkpointing.',
          ],
    );
  },
);

test('says when an import had nothing left to process', () => {
  expect(
    formatNoteOutcome({
      reused: true,
      keptNotes: 0,
      droppedNotes: {},
      unusableAnswers: 0,
    }),
  ).toBe('Already imported. No notes were processed this run.');
});
