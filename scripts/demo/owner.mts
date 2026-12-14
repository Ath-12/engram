import { readFile } from 'node:fs/promises';
import { applyMigrations } from '../storage/migrations.mts';
import { DemoError, withDemoOwner } from './config.mts';

try {
  const action = process.argv[2];
  if (action !== 'migrate' && action !== 'provision')
    throw new DemoError('Specify migrate or provision.');
  await withDemoOwner(process.env, async (client) => {
    if (action === 'migrate') {
      const applied = await applyMigrations(client);
      console.log(`Demo migrations applied: ${applied.length}.`);
    } else {
      const sql = await readFile(
        new URL('./provision.sql', import.meta.url),
        'utf8',
      );
      await client.query(sql);
      console.log('Demo reader provisioned.');
    }
  });
} catch (error) {
  const largeObjectGrantsRemain =
    error instanceof Error && 'code' in error && error.code === 'P2001';
  console.error(
    largeObjectGrantsRemain
      ? 'Demo provisioning requires the administrator to revoke large-object write privileges. See the demo runbook.'
      : error instanceof DemoError
        ? error.message
        : 'Demo owner operation failed. Check the dedicated database, permissions and migration state.',
  );
  process.exitCode = 1;
}
