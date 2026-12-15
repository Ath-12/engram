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
      const managedHost = process.env.ENGRAM_DEMO_MANAGED_HOST === '1';
      const sql = await readFile(
        new URL('./provision.sql', import.meta.url),
        'utf8',
      );
      // This dedicated connection closes after provisioning. Set both modes
      // explicitly so a database setting cannot opt the caller in.
      await client.query(
        "SELECT pg_catalog.set_config('engram.demo_managed_host', $1, false)",
        [managedHost ? 'on' : 'off'],
      );
      await client.query(sql);
      console.log('Demo reader provisioned.');
      if (managedHost) {
        console.warn(
          'Warning: In managed-host mode, large-object function grants are not revoked. We accept this for the isolated, synthetic demo because it can be reseeded and the host caps Free plan storage.',
        );
      }
    }
  });
} catch (error) {
  const code = error instanceof Error && 'code' in error ? error.code : null;
  console.error(
    code === 'P2001'
      ? 'Demo provisioning requires the administrator to revoke large-object write privileges. See the demo runbook.'
      : code === 'P2002'
        ? 'Managed-host provisioning could not verify the demo reader read-only default. Check role and database overrides.'
        : error instanceof DemoError
          ? error.message
          : 'Demo owner operation failed. Check the dedicated database, permissions and migration state.',
  );
  process.exitCode = 1;
}
