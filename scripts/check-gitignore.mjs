import { execFileSync } from 'node:child_process';

const probes = [
  '.env.local',
  'apps/web/.env.local',
  'workers/dream/.venv/pyvenv.cfg',
  'data/nested/private-example.md',
  'engram-data/nested/private-example.txt',
  'sources/nested/private-example.txt',
  '.cache/eval/private-worksheet.md',
  '.cache/main-brains/export/part-1.md',
];

for (const path of probes) {
  const match = execFileSync(
    'git',
    ['check-ignore', '--no-index', '-v', '--', path],
    {
      encoding: 'utf8',
    },
  );

  if (!match.startsWith('.gitignore:') || match.split('\t')[0].includes(':!')) {
    throw new Error(`Expected a repository .gitignore rule to ignore ${path}`);
  }
}

const tracked = execFileSync('git', [
  'ls-files',
  '-ci',
  '--exclude-per-directory=.gitignore',
  '-z',
]);
if (tracked.length) {
  throw new Error('Git tracks files covered by a repository .gitignore rule.');
}
