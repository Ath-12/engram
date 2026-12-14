# Engram dashboard

Open `/` to orbit the brain map or switch to List view. Select a brain and a source, then open a note to see its citations and any open disagreements. Use **Also cited in** to jump to a note’s other sources. Search highlights published notes on the map. Open `/search` for ranked results and the full token proof. The map shows the latest published dream layout on reload.

## Local library

Set `ENGRAM_WEB_MODE=private` and run `pnpm --filter @engram/web dev` from the repository root. Development reads the root `.env.local` if present. Use the pooled `engram_app` `DATABASE_URL` and configure the existing local embedding model through `MODEL_CACHE_DIR`. The server binds to `127.0.0.1`. Import sources through the CLI or MCP.

## Synthetic demo

Demo is the default mode. The server uses the pooled `engram_demo_web` login from `ENGRAM_DEMO_DATABASE_URL` and serves six preset queries. Their 384-dimensional MiniLM vectors stay on the server. Searches calculate both token baselines against the current demo library in a read-only transaction and skip retrieval history. For local tests, `ENGRAM_DEMO_PRESETS_FILE` can override the bundled JSON with one to twenty unique `{ "query": "...", "vector": [...] }` entries, embedded with the same model and normalised to unit length.

### Create and seed the separate Neon project

Run the commands from the repository root in PowerShell 7 after completing the repository's Node, dependency, worker venv, and E: cache setup. [Repository setup](../../AGENTS.md#commands-update-this-section-as-the-project-grows)

1. In Neon, create a **new PostgreSQL 17 project** named `engram-demo`. Use database **`engram_demo`** and database owner **`engram_demo_owner`**. If the creation form gives you a starter database with another name, create the role `engram_demo_owner` under **Roles**, then create database `engram_demo` under **Databases** and select that role as its owner. In **Connect**, choose those exact names and turn connection pooling **off** for the owner. [Neon role setup](https://neon.com/docs/manage/roles)
2. From the checkout root in PowerShell 7, bootstrap the new database. Use a PostgreSQL 17 or newer `psql` client. The block uses Docker's `postgres:17` client if `psql` is absent. Enter the direct endpoint hostname and type the owner password at the `psql` prompt. The query should show `engram_demo` and `engram_demo_owner`.

   ```powershell
   $env:PGHOST = Read-Host 'Demo Neon direct hostname'
   $env:PGDATABASE = 'engram_demo'
   $env:PGUSER = 'engram_demo_owner'
   $env:PGSSLMODE = 'verify-full'
   $env:PGSSLROOTCERT = 'system'
   $bootstrapPath = 'db/bootstrap.sql'
   if (-not (Get-Command psql -ErrorAction SilentlyContinue)) {
     function psql {
       docker run --rm -it --entrypoint psql `
         --env PGHOST --env PGDATABASE --env PGUSER --env PGSSLMODE --env PGSSLROOTCERT `
         --mount "type=bind,source=$((Resolve-Path db).Path),target=/engram-db,readonly" `
         postgres:17 @args
     }
     $bootstrapPath = '/engram-db/bootstrap.sql'
   }
   psql -X -W -c "SELECT current_database(), current_user"
   psql -X -W -v ON_ERROR_STOP=1 --single-transaction --file $bootstrapPath
   $env:ENGRAM_DEMO_EXPECT_HOST = $env:PGHOST
   $env:ENGRAM_DEMO_OWNER_DATABASE_URL = Read-Host -MaskInput 'Demo direct owner URL'
   pnpm demo:migrate
   ```

   Bootstrap is the initial setup step, before adding the public reader. `demo:migrate` uses Engram's existing migration runner with the explicit demo owner URL. Use a TLS-enabled URL from the demo project's Connect dialog.

3. In an interactive owner session, run `\password engram_app` and choose the seed login password. Exit with `\q`. In the same shell, run the seed with the **pooled** demo writer URL. Use the expected hostname from the pooled endpoint, including its `-pooler` suffix on Neon. The seed ingests the checked-in fictional fixtures, uses fake local provider replies, and runs the normal embedding and dream pipeline. Its summary verifies the published notes and sources, six named brains, one merge, one open disagreement, and coordinates. [Fixture manifest](../../scripts/demo/fixtures/manifest.json)

   ```powershell
   psql -X -W
   # At the psql prompt, run \password engram_app, then \q.
   $env:MODEL_CACHE_DIR = "$PWD/.cache/models"
   $env:ENGRAM_DEMO_EXPECT_HOST = Read-Host 'Demo Neon pooled hostname'
   $env:ENGRAM_DEMO_SEED_DATABASE_URL = Read-Host -MaskInput 'Demo pooled engram_app URL'
   pnpm demo:seed
   Remove-Item Env:ENGRAM_DEMO_SEED_DATABASE_URL
   ```

4. Reset the expected hostname to the direct endpoint and provision the reader. You can rerun provisioning after migrations to verify the grants. It preserves existing passwords and refuses an unexpected target or an overprivileged login.

   ```powershell
   $env:ENGRAM_DEMO_EXPECT_HOST = $env:PGHOST
   pnpm demo:provision
   pnpm demo:provision
   psql -X -W
   # At the psql prompt, run \password engram_demo_web, then \q.
   Remove-Item Env:ENGRAM_DEMO_OWNER_DATABASE_URL
   ```

   Check the pooled reader with `psql -X -W -h <demo-pooled-host> -U engram_demo_web -d engram_demo`. Run `BEGIN READ ONLY;`, `SET LOCAL ROLE engram_search;`, `SELECT count(*) FROM engram.current_note_layout;`, then `ROLLBACK;`. The count should match the seed summary. A separate `DELETE FROM engram.memory_notes WHERE false;` should fail with a permissions error.

### Configure Vercel and verify the judge URL

1. Import the repository into Vercel after publishing the branch you intend to deploy. Set **Root Directory** to `apps/web`, enable **Include source files outside of the Root Directory in the Build Step**, and select **Next.js** and **Node.js 22.x**. Keep the build and install commands from `vercel.json`. Vercel selects the patch release inside Node 22, so the hosting install override allows that patch while the repo retains its exact local Node pin. [Vercel monorepo setup](https://vercel.com/docs/monorepos)
2. In **Settings → Environment Variables**, set these values for **Production**. Use only the dedicated demo login for the deployed database connection.

   | Name                           | Value                                                         |
   | ------------------------------ | ------------------------------------------------------------- |
   | `ENGRAM_WEB_MODE`              | `demo`                                                        |
   | `ENGRAM_DEMO_DATABASE_URL`     | TLS-enabled pooled URL for `engram_demo_web` on `engram_demo` |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1`, to use the repository's pinned pnpm version              |

   In **Settings → Environments → Production → Branch Tracking**, select `codex/engram-demo` if deploying the task branch, or `main` after merge. Use **Deployments → Create Deployment** and enter that branch. Under **Deployment Protection**, confirm the Production URL permits signed-out visitors. [Vercel production branch setup](https://vercel.com/docs/git#production-branch) · [Vercel Corepack setup](https://vercel.com/docs/builds/configure-a-build#corepack)

3. In **Firewall → Configure → New Rule**, select **Request Path → Matches expression** and enter `^/(search/?|api/search/?|api/map/.*)?$`. Choose **Rate Limit → Fixed Window**, key **IP**, **60 requests** per **60 seconds**, and **429 Too Many Requests**. Save and publish. This rule includes the map and search pages plus their APIs. Each server process also allows 30 search requests and 30 combined note and label requests per minute. [Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)
4. In a signed-out browser, open the Production URL and check the synthetic banner and globe controls. Open a note on the map and verify its citation has a passage location. Run a preset on `/search` and check returned tokens, the whole-library baseline, and the searched-brain baseline. Confirm the displayed sources belong to the fixture manifest and compare the map's note count to the seed summary.

## Checks

`pnpm --filter @engram/web build:offline` runs the production build with TCP connections blocked and runtime database and model settings cleared. The browser acceptance check starts that build, runs a search against disposable Postgres, and compares the results to MCP. To run it with the storage checks, set `ENGRAM_WEB_E2E=1` before `pnpm test:storage`. Install Chromium with `pnpm --filter @engram/web exec playwright install chromium` first. On Windows, set `PLAYWRIGHT_BROWSERS_PATH` to `E:\Projects\Engram\.cache\ms-playwright` for installation and tests, and use the repository’s E: temp and cache paths. The synthetic desktop and mobile captures go to `.cache/web-evidence`.

Set `ENGRAM_DEMO_E2E=1` and the local `MODEL_CACHE_DIR` before `pnpm test:storage` to seed the full public demo into disposable Postgres, build and start production Next.js, and run the signed-out Chromium smoke. This check also exercises reader provisioning, verifies source IDs against the seed, and tests the rate limits. To rebuild the server-only preset vectors after editing the fixture queries, run `pnpm demo:seed --write-presets` with the same local model cache.
