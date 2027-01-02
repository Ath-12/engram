# AGENTS.md — Engram

## What Engram is
A shared, self-maintaining memory brain for AI agents. Sources (transcripts, docs, notes) are ingested once, distilled into small self-contained memory notes, embedded, clustered into named "brains", and served to agents over MCP. A nightly "dream cycle" merges duplicates, flags contradictions and re-clusters. Every retrieval reports tokens returned vs a full-dump baseline.

## Repo layout (target)
- packages/core   — TypeScript library: ingest, chunk, distil, embed, store, retrieve, token accounting, provider switch
- packages/mcp    — MCP server exposing core as tools (stdio first, HTTP later)
- apps/web        — Next.js dashboard: ingest, brains, proof meter, 3D brain map
- workers/dream   — Python: clustering (HDBSCAN), 3D layout (UMAP), dedupe, contradiction flags, labels
- eval/           — retrieval evaluation set and script
- docs/           — ARCHITECTURE.md, adr/, HANDOVER.md, DECISIONS.md, guides
- evidence/       — EVIDENCE.md, a short log of finished work, plus screenshots from the contest

## Tech rules
- TypeScript strict mode, Node 22, pnpm workspaces. Python 3.13 for workers/dream only, always inside workers/dream/.venv.
- This machine is Windows and the C: drive is nearly full. Never install packages globally or write caches to C:. Model files and caches go under MODEL_CACHE_DIR (on E:).
- Database: Neon Postgres + pgvector, but code must work on any Postgres with pgvector (self-hosters). All schema changes are SQL migration files in db/migrations, never manual. The app connects with a least-privilege role; only migrations use the owner role.
- Only TypeScript code creates embeddings. Python reads stored vectors and never embeds.
- All LLM calls go through one provider interface in packages/core. Providers are tried in the order of LLM_PROVIDERS (OpenAI-compatible endpoints: Groq first, local Ollama as fallback). Never hard-code a provider.
- Never commit secrets. Read keys only from environment variables. Never print keys in logs.
- Never delete memory notes automatically. The dream cycle may merge (keeping provenance) or flag; deletion needs a human.
- The Neon MCP server (when connected) is for development only and limited to the engram project. Use it to inspect; change the schema only through migration files.

## Working rules
- For any task that changes code across more than 2 files or makes a design choice, propose a plan first and wait for approval. Bookkeeping edits (evidence entries, screenshots, handover, PR text) don't need a plan.
- Write or update tests with every change. Run tests and the linter before committing. Never commit failing tests.
- Keep changes small: one feature or fix per branch and per pull request. Never push directly to main after the first setup commit.
- When something is ambiguous, ask me instead of guessing.
- Codex and Claude Code may both write code here. Each works on its own branch.
- After a pull request is merged, remove its worktree, once any files that can't be rebuilt are saved.
- Explain in plain language what you changed and why at the end of every task. I am learning, so name any new concept you used in one sentence.

## Sessions and handover
- At the start of a session: read AGENTS.md, docs/HANDOVER.md and the latest entries of docs/DECISIONS.md, summarise where we are, then wait for my task.
- When I say the session is ending, or when this thread is getting long: overwrite docs/HANDOVER.md (done, current state, decisions, open questions, exact next task), append new decisions to docs/DECISIONS.md, complete the evidence entry, and commit on the current branch.

## Commands (update this section as the project grows)

Use Node `22.17.0`, pnpm `12.26.0`, and CPython `3.13.6`. The pins are in `.nvmrc`, `package.json`, and `workers/dream/.python-version` and `pyproject.toml`. Run these commands from the repository root on E:.

```powershell
New-Item -ItemType Directory -Force .cache/tmp | Out-Null
$env:TEMP = "$PWD/.cache/tmp"
$env:TMP = $env:TEMP
$env:NEXT_TELEMETRY_DISABLED = '1'
pnpm install --frozen-lockfile
py -3.13 -m venv workers/dream/.venv
./workers/dream/.venv/Scripts/python.exe -m pip install --group workers/dream/pyproject.toml:test
```

- `pnpm test` runs Vitest for core, MCP, web, and eval, plus pytest in the dream worker's `.venv`.
- `pnpm test:storage` runs Postgres storage integration checks against a disposable container. Verify Docker's disk image is on E: first. See [storage setup](db/README.md).
- `pnpm db:migrate` applies committed migrations using the owner connection. See [migration steps](db/README.md#applying-migrations-later).
- `pnpm lint` runs ESLint, strict TypeScript checks, and Prettier checks on the scaffold.
- `pnpm eval` runs the 30 P4 queries locally using `DATABASE_URL` and appends aggregate retrieval scores to `eval/RESULTS.md`. Apply the [current schema](db/README.md#current-schema) first. CI runs a synthetic eval against disposable Postgres.
- `pnpm ingest --source-key <key> <relative-path>` imports one file under `ENGRAM_IMPORT_ROOT` using the pooled app connection. It prints destinations before reading the file, then completed chunks, accepted notes, original source tokens and provider attempts made by this invocation (including warm-ups and retries).
  File import verifies the opened handle before reading. On Windows it tries PowerShell 7, then Windows PowerShell 5.1. On Linux it uses `/proc`.
- `pnpm dream` runs one [dream cycle](workers/dream/README.md) in the worker venv. Follow the [current schema and dream upgrade instructions](db/README.md#current-schema) first. The TypeScript bridge checks up to 40 new pairs and makes up to 120 attempts across the first two eligible configured providers. Brain labels share that budget. The worker clusters canonical vectors with HDBSCAN and publishes named brains, centroids, memberships, duplicate merges, lineage, contradictions and pair decisions together using the pooled app connection. Unchecked pairs and missing labels can resume on later runs.
- `pnpm notes:lost` prints read-only counts of dropped notes by reason through the pooled app connection. It needs migration `0019`. With `0020` it also shows repair progress.
- `pnpm library:counts` prints read-only counts of searchable notes, and of notes and files in Devanagari, through the pooled app connection. It prints no note text or file names.
- `pnpm brains <list|export|sort|undo|set|sample>` manages the person's main brains through the pooled app connection and calls no provider. `list`, `sort` and `undo` only check unless `--run` is given. Exports hold private notes and go to `.cache/main-brains`. It needs migration `0021`. See [main brains](README.md#organise-notes-into-main-brains).
- `pnpm notes:repair` checks which chunks lost notes to quote matching. It lists the waiting files with short source IDs. `--run --max-chunks <n>` asks the first configured provider for the missing notes and only adds. Add `--source <id prefix>` to repair one file. It needs migration `0020` and the original files under `ENGRAM_IMPORT_ROOT`. See [recovery steps](README.md#recover-lost-notes).
- `pnpm contradictions:list` lists visible open flags, short note IDs and source counts.
- `pnpm contradictions:resolve --flag-id <id> --reason "<text>"` records a human resolution through the pooled app connection.
- `pnpm source:retire --source-id <id> --reason "<text>"` records retirement using the pooled app connection.
- `pnpm source:correct --previous-source-id <id> --source-key <key> <relative-path> --reason "<text>"` imports a replacement under `ENGRAM_IMPORT_ROOT` using the pooled app connection. Publication retires the predecessor in the same transaction.
- Follow the [private dashboard startup](README.md#5-open-the-private-dashboard-and-search) to start the App Router dashboard on the loopback interface. The pinned Node version requires the documented workaround for the dev script.
- `node scripts/check-gitignore.mjs` checks ignore rules and tracked paths without opening any private files. Keep the real corpus in `E:\engram-data` outside the checkout.

pnpm, Corepack, npm and pip keep their stores and caches where your own user settings put them, so every checkout and worktree shares them. If your system drive is short of space, set these once for your user to folders on another drive: pnpm `storeDir` and `cacheDir`, `PNPM_HOME`, `COREPACK_HOME`, npm `cache` and `PIP_CACHE_DIR`. On Linux or macOS, create the worker environment with `python3.13 -m venv workers/dream/.venv` and run `workers/dream/.venv/bin/python -m pip install --group workers/dream/pyproject.toml:test`.

## Commit format
Conventional commits (feat, fix, test, docs, refactor, chore, ci) with a short body, ending in trailers that name the tool and model that were really used:
Tool: <Codex|Claude Code>
Model: <model id>

## Pull requests
- Title: conventional-commit style, e.g. "feat(core): add chunker".
- Body: a normal description that fills .github/pull_request_template.md: what changed, why, and how it was tested.

## Evidence log (required)
At the end of every task, append a short entry to evidence/EVIDENCE.md using the template there: date, what was done, result, pull request link. Leave older entries as they are.

## Memory (from week 2)
The Engram MCP server is available as a tool. Before starting a task, search Engram's "engram-dev" brain for related past decisions. After a task, save any new decision as a memory note.
