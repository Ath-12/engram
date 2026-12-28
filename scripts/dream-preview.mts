import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { embeddingModel } from '../packages/core/src/embed.node.ts';

function fail(reason: string) {
  console.error(reason);
  process.exitCode = 1;
}

// Never forward diagnostics, environment files or provider settings.
function preview() {
  const args = process.argv.slice(2);
  const sample = args.length === 1 && args[0] === '--sample';
  if (args.length && !sample) return fail('Unsupported preview option.');
  if (sample && !process.stdout.isTTY)
    return fail('Sampling requires an interactive terminal.');
  const url = process.env.DATABASE_URL;
  if (!url) return fail('Database connection is not configured.');
  const cwd = new URL('../workers/dream/', import.meta.url);
  const python = fileURLToPath(
    new URL(
      process.platform === 'win32'
        ? '.venv/Scripts/python.exe'
        : '.venv/bin/python',
      cwd,
    ),
  );
  const { status, stdout, error } = spawnSync(
    python,
    ['-B', '-m', 'dream.preview'],
    {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        TMPDIR: process.env.TMPDIR,
        PYTHONUTF8: '1',
        OMP_NUM_THREADS: '1',
        OPENBLAS_NUM_THREADS: '1',
      },
      input: JSON.stringify({ url, model: embeddingModel, sample }),
    },
  );
  if (error) return fail('Preview worker could not start.');
  if (status === 2) return fail('Database connection failed.');
  if (status === 3) return fail('The read-only snapshot could not be loaded.');
  if (status === 4)
    return fail(
      'Sampling needs ten groups of five notes, including five recovered groups.',
    );
  if (status !== 0) return fail('Grouping could not be completed.');
  if (!sample) {
    if (!/^\d+(?: \d+){5}$/.test(stdout.trim()))
      return fail('Invalid preview counts.');
    console.log(stdout.trim());
    return;
  }
  const sections: unknown = JSON.parse(stdout);
  if (!Array.isArray(sections) || sections.length !== 10) throw new Error();
  const output = sections.map(({ notes, recovered }, index) => {
    if (
      typeof recovered !== 'boolean' ||
      !Array.isArray(notes) ||
      notes.length !== 5
    )
      throw new Error();
    const excerpts = notes.map((note: unknown) => {
      if (typeof note !== 'string') throw new Error();
      return (
        '  - ' +
        Array.from(note.replace(/[\p{C}\p{Z}]+/gu, ' ').trim())
          .slice(0, 160)
          .join('')
      );
    });
    return [
      `Brain ${index + 1}${recovered ? ' (recovered)' : ''}`,
      ...excerpts,
    ].join('\n');
  });
  console.log(output.join('\n\n'));
}
try {
  preview();
} catch {
  fail('Invalid preview response.');
}
