# Engram dashboard

Open `/` to orbit the brain map or switch to List view. Select a brain and a source, then open a note to see its citations and any open disagreements. Use **Also cited in** to jump to a note’s other sources. Search highlights published notes on the map. Open `/search` for ranked results and the full token proof. The map shows the latest published dream layout on reload.

## Local library

Set `ENGRAM_WEB_MODE=private` and run `pnpm --filter @engram/web dev` from the repository root. Development reads the root `.env.local` if present. Use the pooled `engram_app` `DATABASE_URL` and configure the existing local embedding model through `MODEL_CACHE_DIR`. The server binds to `127.0.0.1`. Import sources through the CLI or MCP.

## Synthetic demo

Demo is the default mode. Point `ENGRAM_DEMO_DATABASE_URL` at a separate, synthetic-only database using its pooled `engram_app` credentials. Set `ENGRAM_DEMO_PRESETS_FILE` to the server-side location of a JSON array of `{ "query": "...", "vector": [...] }` objects. Provide one to twenty unique query texts with normalized 384-dimensional vectors embedded in the same configuration as the seeded notes. The browser gets the sample labels. Searching a preset runs live retrieval against that database without writing retrieval history. Each server process admits up to 30 search requests per minute. Close-up label batches and note inspections share a separate allowance of 30 requests per minute. The hosted demo will also need an ingress rate limit.

## Checks

`pnpm --filter @engram/web build:offline` runs the production build with TCP connections blocked and runtime database and model settings cleared. The browser acceptance check starts that build, runs a search against disposable Postgres, and compares the results to MCP. To run it with the storage checks, set `ENGRAM_WEB_E2E=1` before `pnpm test:storage`. Install Chromium with `pnpm --filter @engram/web exec playwright install chromium` first. On Windows, set `PLAYWRIGHT_BROWSERS_PATH` to `E:\Projects\Engram\.cache\ms-playwright` for installation and tests, and use the repository’s E: temp and cache paths. The synthetic desktop and mobile captures go to `.cache/web-evidence`.
