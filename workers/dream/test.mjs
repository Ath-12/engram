import { spawnSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const executable =
  process.platform === 'win32'
    ? '.venv/Scripts/python.exe'
    : '.venv/bin/python';
const python = fileURLToPath(new URL(executable, import.meta.url));
const result = spawnSync(python, ['-m', 'pytest'], { stdio: 'inherit' });

if (result.error) {
  console.error(
    'Set up the dream worker virtual environment using the commands in AGENTS.md.',
  );
  console.error(result.error.message);
}
process.exitCode = result.status ?? 1;
