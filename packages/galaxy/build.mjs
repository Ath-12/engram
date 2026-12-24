import { build } from 'esbuild';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';

await rm('dist/migrations', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await build({
  entryPoints: { cli: 'src/cli.ts', server: '../mcp/src/index.ts' },
  outdir: 'dist',
  platform: 'node',
  target: 'node22',
  format: 'esm',
  bundle: true,
  packages: 'external',
  legalComments: 'none',
});
await cp('../../LICENSE', 'LICENSE');
await cp('../../db/bootstrap.sql', 'dist/bootstrap.sql');
for (const file of await readdir('../../db/migrations')) {
  if (/^\d+_[a-z0-9_]+\.sql$/.test(file))
    await cp('../../db/migrations/' + file, 'dist/migrations/' + file);
}
