import { execFileSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
  chmod,
  lstat,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Settings {
  DATABASE_URL: string;
  MODEL_CACHE_DIR: string;
  ENGRAM_IMPORT_ROOT: string;
}

export const configDirectory = () => join(homedir(), '.engram-galaxy');

export async function prepareDirectory(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!(await lstat(dir)).isDirectory())
    throw new Error('Invalid config folder');
  if (process.platform === 'win32') {
    const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {
      encoding: 'utf8',
    }).match(/S-1-[0-9-]+/)?.[0];
    if (!sid) throw new Error('Missing Windows identity');
    execFileSync(
      'icacls.exe',
      [dir, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'],
      { stdio: 'ignore' },
    );
  } else await chmod(dir, 0o700);
}

export async function saveConfig(dir: string, settings: Settings) {
  const temp = await mkdtemp(join(dir, 'setup-'));
  try {
    if (process.platform === 'win32') await prepareDirectory(temp);
    const file = join(temp, 'config.json');
    await writeFile(file, JSON.stringify(settings), {
      mode: 0o600,
      flag: 'wx',
    });
    await rename(file, join(dir, 'config.json'));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export async function loadConfig() {
  const settings = JSON.parse(
    await readFile(join(configDirectory(), 'config.json'), 'utf8'),
  );
  for (const key of ['DATABASE_URL', 'MODEL_CACHE_DIR', 'ENGRAM_IMPORT_ROOT']) {
    if (typeof settings[key] !== 'string' || !settings[key])
      throw new Error('Missing setting');
    process.env[key] = settings[key];
  }
}
