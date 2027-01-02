# Engram dashboard

Open `/` to orbit the brain map or switch to List view. Select a brain and a source, then open a note to see its citations and any open disagreements. Use **Also cited in** to jump to a note’s other sources. Search highlights matching published notes across brains. Open `/search` for ranked results and the full token proof. The map shows the latest published dream layout on reload.

## Main brains

Once the library has [main brains](../../README.md#organise-notes-into-main-brains), the dashboard shows them in place of the dream's brains. It uses the same groups and counts as `get_brain`.

- **Three levels.** Open a main brain to see its files and projects, then open one to see its notes. The browser's Back button closes one level at a time and leaves the page from the whole galaxy. A search adds no step.
- **One star per note.** A note that cites two files is drawn in the file of its first citation. The other file counts it too and lists it under **Notes that also cite this source**.
- **Positions are for display only.** They are worked out on each load and never saved. A note that is newer than the last dream gets a fixed place from its ID.
- **Names.** On a desktop every main brain with notes shows its name in the whole galaxy. On a phone only the names that fit are shown.
- **Lines** join main brains whose average notes are alike, with the same rule as between the dream's brains. Unsorted gets none.

Without main brains, or without migration `0021`, the galaxy is the same as before. The code is in `packages/core/src/main-brain-galaxy.ts`, `app/main-brain-layout.ts` and `app/map-history.ts`.

## Local library

Set `ENGRAM_WEB_MODE` to private in the root `.env.local`. Use the pooled `engram_app` `DATABASE_URL` and configure the existing local embedding model through `MODEL_CACHE_DIR`. With the pinned Node version, follow the [verified development-server workaround](../../README.md#5-open-the-private-dashboard-and-search). The server binds to `127.0.0.1`. Import sources through the CLI or MCP.

## Synthetic demo

Demo is the default mode. The server uses the pooled `engram_demo_web` login from `ENGRAM_DEMO_DATABASE_URL` and serves twelve preset queries. Their 384-dimensional MiniLM vectors stay on the server. Searches calculate both token baselines against the current demo library in a read-only transaction and skip retrieval history. For local tests, `ENGRAM_DEMO_PRESETS_FILE` can override the bundled JSON with one to twenty unique `{ "query": "...", "vector": [...] }` entries, embedded with the same model and normalised to unit length.

### Update the existing six-topic demo

These are manual release steps for the maintainer. The update adds Customer Support, Product Launch, AI Agents, Web Security, Study Notes and Personal Finance. Each topic has two fictional files and a sample question. The original twelve files stay unchanged.

1. Use the reviewed demo-content revision on E: with the [pinned tools, worker environment and caches](../../AGENTS.md#commands-update-this-section-as-the-project-grows). Confirm the existing dedicated `engram_demo` database uses the current schema and contains only the original demo. Take a backup and record the current web deployment. Pause the scheduled demo dream during the update.
2. From the repository root in PowerShell 7, use the existing demo writer login. Enter the exact host from the URL, without its port. The URL must use `engram_app`, database `engram_demo` and `sslmode=verify-full`. Keep the writer credential out of the web deployment.

   ```powershell
   Remove-Item Env:PGOPTIONS -ErrorAction SilentlyContinue
   $env:MODEL_CACHE_DIR = "$PWD/.cache/models"
   $env:ENGRAM_DEMO_EXPECT_HOST = Read-Host 'Demo writer hostname'
   $env:ENGRAM_DEMO_SEED_DATABASE_URL = Read-Host -MaskInput 'Demo writer URL'
   try {
     pnpm demo:seed
     if ($LASTEXITCODE -ne 0) { throw 'Stop before deployment and inspect the seed error.' }
   } finally {
     Remove-Item Env:ENGRAM_DEMO_SEED_DATABASE_URL, Env:ENGRAM_DEMO_EXPECT_HOST
   }
   ```

3. Expect 12 named brains and 24 sources. Both disposable checks returned 193 searchable notes. The seed verifies every preset against its brain. It can resume after interruption. If it rejects unexpected files or manual notes, check the target and stop. Do not clear the database or rerun provisioning.
4. Deploy the reviewed web revision using the existing read-only demo configuration. Update the scheduled demo dream to the same manifest before resuming it. Open the demo in a fresh browser, choose **Try a sample question** and ask how long Lantern Support allows for a refund. Verify the 30-day answer and open its source. Check the original ceramics question too.
5. If rollback is needed, pause the demo dream, restore the pre-update backup and previous web and worker revisions together, then check the original questions before resuming the schedule.

### Create and seed a dedicated PostgreSQL database

Run the commands from the repository root in PowerShell 7 after completing the repository's Node, dependency, worker venv, and E: cache setup. [Repository setup](../../AGENTS.md#commands-update-this-section-as-the-project-grows)

1. Create a dedicated **PostgreSQL 17** database named **`engram_demo`**. Use **`engram_demo_owner`** as its owner, with `LOGIN` and `CREATEROLE`. Have a PostgreSQL superuser run `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;` on this database before bootstrap. The superuser also applies the database-scoped large-object revocations in step 4. For standard Neon, use the [managed-host setup](#create-and-seed-a-managed-host-demo-on-neon).
2. From the checkout root in PowerShell 7, bootstrap the new database. Use a PostgreSQL 17 or newer `psql` client. The block uses Docker's `postgres:17` client if `psql` is absent. Enter the direct TLS endpoint hostname and type the owner password at the `psql` prompt. The query should show `engram_demo` and `engram_demo_owner`.

   ```powershell
   $env:PGHOST = Read-Host 'Demo PostgreSQL direct hostname'
   $env:PGPORT = Read-Host 'Demo PostgreSQL direct port (press Enter for 5432)'
   $env:PGDATABASE = 'engram_demo'
   $env:PGUSER = 'engram_demo_owner'
   $env:PGSSLMODE = 'verify-full'
   $env:PGSSLROOTCERT = 'system'
   $bootstrapPath = 'db/bootstrap.sql'
   $largeObjectPath = 'db/demo-large-objects.sql'
   if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
     function psql {
       docker run --rm -it --entrypoint psql `
        --env PGHOST --env PGPORT --env PGDATABASE --env PGUSER --env PGSSLMODE --env PGSSLROOTCERT `
         --mount "type=bind,source=$((Resolve-Path db).Path),target=/engram-db,readonly" `
         postgres:17 @args
     }
     $bootstrapPath = '/engram-db/bootstrap.sql'
     $largeObjectPath = '/engram-db/demo-large-objects.sql'
   }
   psql -X -W -c "SELECT current_database(), current_user"
   psql -X -W -v ON_ERROR_STOP=1 --single-transaction --file $bootstrapPath
   $env:ENGRAM_DEMO_EXPECT_HOST = $env:PGHOST
   $env:ENGRAM_DEMO_OWNER_DATABASE_URL = Read-Host -MaskInput 'Demo direct owner URL'
   pnpm demo:migrate
   ```

   Bootstrap is the initial setup step, before adding the public reader. `demo:migrate` uses Engram's existing migration runner with the explicit demo owner URL. Put the hostname and port in the URL authority. Use `sslmode=verify-full` in TLS-enabled owner and seed URLs. The validator also accepts `sslmode=require` and the `channel_binding` parameter. Clear `PGOPTIONS` before running the demo commands.

3. In an interactive owner session, run `\password engram_app` and choose the seed login password. Exit with `\q`. In the same shell, run the seed with the dedicated demo writer URL. If using a pooler, enter the exact pooled hostname for the host check. The seed ingests the checked-in fictional fixtures, uses fake local provider replies, and runs the normal embedding and dream pipeline. Its summary verifies the published notes and sources, twelve named brains, one merge, one open disagreement, and coordinates. [Fixture manifest](../../scripts/demo/fixtures/manifest.json)

   ```powershell
   psql -X -W
   # At the psql prompt, run \password engram_app, then \q.
   $env:MODEL_CACHE_DIR = "$PWD/.cache/models"
   $env:ENGRAM_DEMO_EXPECT_HOST = Read-Host 'Demo writer hostname'
   $env:ENGRAM_DEMO_SEED_DATABASE_URL = Read-Host -MaskInput 'Demo engram_app URL'
   pnpm demo:seed
   Remove-Item Env:ENGRAM_DEMO_SEED_DATABASE_URL
   ```

4. Have the PostgreSQL superuser apply the large-object revocations on `engram_demo`. Reset the expected hostname to the direct endpoint and provision the reader as `engram_demo_owner`. Both operations can be rerun. Owner provisioning preserves existing passwords and refuses a login with effective write privileges, including large-object creation and writes.

   ```powershell
   $demoAdministrator = Read-Host 'Demo PostgreSQL superuser role'
   psql -X -W -U $demoAdministrator -v ON_ERROR_STOP=1 --single-transaction --file $largeObjectPath
   $env:ENGRAM_DEMO_EXPECT_HOST = $env:PGHOST
   pnpm demo:provision
   pnpm demo:provision
   psql -X -W
   # At the psql prompt, run \password engram_demo_web, then \q.
   Remove-Item Env:ENGRAM_DEMO_OWNER_DATABASE_URL
   ```

   Check the reader with `psql -X -W -h <demo-reader-host> -U engram_demo_web -d engram_demo`. Run `BEGIN READ ONLY;`, `SET LOCAL ROLE engram_search;`, `SELECT count(*) FROM engram.current_note_layout;`, then `ROLLBACK;`. The count should match the seed summary. A separate `DELETE FROM engram.memory_notes WHERE false;` should fail with a permissions error. `SELECT has_function_privilege(current_user, 'pg_catalog.lo_create(oid)', 'EXECUTE');` should return `false`.

### Create and seed a managed-host demo on Neon

1. Create a separate Neon Free plan project on PostgreSQL 17 for the synthetic demo. In the Neon Console, create the administrative role `engram_demo_owner`, then add the database `engram_demo` and select that role as its owner. Use the direct connection for this role. The bootstrap and provision commands create the restricted runtime roles through SQL. [Neon roles](https://neon.com/docs/manage/roles) · [Neon databases](https://neon.com/docs/manage/databases)
2. Follow steps 2 and 3 above in order. Bootstrap installs `vector` as the demo owner, `pnpm demo:migrate` applies the schema, and `pnpm demo:seed` loads the checked-in fictional fixtures. Use the direct owner hostname for bootstrap and migrations, and the exact writer hostname for seeding. Clear `PGOPTIONS` and use `sslmode=verify-full` in both URLs. [Neon pgvector setup](https://neon.com/docs/extensions/pgvector)
3. In the same shell, restore the expected host to the direct owner endpoint and opt in for provisioning. Expect one warning about the remaining large-object grants.

   ```powershell
   $env:ENGRAM_DEMO_EXPECT_HOST = $env:PGHOST
   $env:ENGRAM_DEMO_MANAGED_HOST = '1'
   try {
     pnpm demo:provision
     if ($LASTEXITCODE -ne 0) { throw 'Demo provisioning failed.' }
   } finally {
     Remove-Item Env:ENGRAM_DEMO_MANAGED_HOST
   }
   psql -X -W
   # At the owner prompt, run \password engram_demo_web, then \q.
   Remove-Item Env:ENGRAM_DEMO_OWNER_DATABASE_URL
   ```

4. Open a fresh direct TLS connection as `engram_demo_web` on `engram_demo`. Run `SHOW default_transaction_read_only;` and confirm it returns `on`. Then run `BEGIN READ ONLY;`, `SET LOCAL ROLE engram_search;`, `SELECT count(*) FROM engram.current_note_layout;`, and `ROLLBACK;`. The count should match the seed summary. Use the pooled TLS URL for the same reader role when configuring Vercel.

Neon controls the grants on built-in large-object functions. Managed-host provisioning leaves those grants in place, keeps the restricted reader and table, schema, and database privilege checks, and sets the reader's default transactions to read-only. The app also opens its read transactions explicitly. Someone with the reader credentials can request a read-write transaction directly and use large objects to consume storage, potentially making the demo unavailable. We accept this for the isolated, synthetic, reseedable demo within the Free plan's storage limit. [Neon built-in function privileges](https://neon.com/docs/manage/database-access#built-in-function-privileges) · [Neon Free plan](https://neon.com/docs/introduction/plans#free-plan)

### Nightly demo dream

The **Nightly Demo Dream** workflow runs daily at 02:17 India time. It refreshes brains, note positions, duplicate merges, and disagreement flags using the existing synthetic fixtures and a local fixture provider. The job verifies the demo target and the seeded sources before running the worker.

Add both repository secrets under **Settings → Secrets and variables → Actions**.

- `ENGRAM_DEMO_DREAM_DATABASE_URL` for the pooled `engram_app` URL on `engram_demo` with `sslmode=verify-full`.
- `ENGRAM_DEMO_EXPECT_HOST` for the exact pooled demo hostname.

To start a run manually, open **Actions → Nightly Demo Dream → Run workflow** and select `main`.

GitHub disables scheduled workflows in public repositories after 60 days without repository activity. Re-enable the workflow, then use **Run workflow** if you want an immediate run. [GitHub workflow settings](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)

### Configure Vercel and verify the judge URL

1. Import the repository into Vercel after publishing the branch you intend to deploy. Set **Root Directory** to `apps/web`, enable **Include source files outside of the Root Directory in the Build Step**, and select **Next.js** and **Node.js 22.x**. Keep the build and install commands from `vercel.json`. Vercel selects the patch release inside Node 22, so the hosting install override allows that patch while the repo retains its exact local Node pin. [Vercel monorepo setup](https://vercel.com/docs/monorepos)
2. In **Settings → Environment Variables**, set these values for **Production**. Use only the dedicated demo login for the deployed database connection.

   | Name                           | Value                                                         |
   | ------------------------------ | ------------------------------------------------------------- |
   | `ENGRAM_WEB_MODE`              | `demo`                                                        |
   | `ENGRAM_DEMO_DATABASE_URL`     | TLS-enabled pooled URL for `engram_demo_web` on `engram_demo` |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1`, to use the repository's pinned pnpm version              |

   In **Settings → Environments → Production → Branch Tracking**, select `codex/engram-demo` if deploying the task branch, or `main` after merge. Use **Deployments → Create Deployment** and enter that branch. Under **Deployment Protection**, confirm the Production URL permits signed-out visitors. [Vercel production branch setup](https://vercel.com/docs/git#production-branch) · [Vercel Corepack setup](https://vercel.com/docs/builds/configure-a-build#corepack)

3. In **Firewall → Configure → New Rule**, select **Request Path → Matches expression** and enter `^/(search/?|api/search/?|api/map/.*)?$`. Choose **Rate Limit → Fixed Window**, key **IP**, **60 requests** per **60 seconds**, and **429 Too Many Requests**. Save and publish. This rule includes the map and search pages plus their APIs. Each server process also allows 30 search requests and 120 combined valid note and label requests per minute. [Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)
4. In a signed-out browser, open the Production URL and check the synthetic banner and globe controls. Open a note on the map and verify its citation has a passage location. Run a preset on `/search` and check returned tokens, the whole-library baseline, and the Contributing brains total. Deploying library-wide search reuses the existing seed and preset vectors. Confirm the displayed sources belong to the fixture manifest and compare the map's note count to the seed summary.

## Checks

`pnpm --filter @engram/web build:offline` runs the production build with TCP connections blocked and runtime database and model settings cleared. The browser acceptance check starts that build, runs a search against disposable Postgres, and compares the results to MCP. A second run checks main brains on 3,701 made-up notes, including names, groups, Back, links and search. To run them with the storage checks, set `ENGRAM_WEB_E2E=1` before `pnpm test:storage`. Install Chromium with `pnpm --filter @engram/web exec playwright install chromium` first. On Windows, set `PLAYWRIGHT_BROWSERS_PATH` to `E:\Projects\Engram\.cache\ms-playwright` for installation and tests, and use the repository’s E: temp and cache paths. The synthetic desktop and mobile captures go to `.cache/web-evidence`.

Set `ENGRAM_DEMO_E2E=1` and the local `MODEL_CACHE_DIR` before `pnpm test:storage` to seed the full public demo into disposable Postgres, build and start production Next.js, and run the signed-out Chromium smoke. This check also exercises reader provisioning, verifies source IDs against the seed, and tests the rate limits. To rebuild the server-only preset vectors after editing the fixture queries, run `pnpm demo:seed --write-presets` with the same local model cache.
