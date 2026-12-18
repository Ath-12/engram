# Engram

Engram is a shared memory layer for AI agents with cited notes, local embeddings, dream-cycle maintenance (nightly in the synthetic demo), MCP tools, a 3D brain map and token proof.

## The problem

Growing context can make it harder for agents to find the information that matters to a task (context rot). Repeatedly sending the same documents consumes tokens, and agents can lose access to notes held in another session or tool. Engram lets connected agents retrieve relevant notes from one shared library. [Problem and privacy model](docs/PROBLEM.md)

## How it works

1. **Ingest** Markdown and plain-text files as source versions and split them into passages.
2. **Distil** useful claims into notes linked to supporting passages through a configurable LLM provider.
3. **Embed** notes and search queries locally using the pinned `Xenova/all-MiniLM-L6-v2` model.
4. **Store** notes, vectors, citations and token counts in PostgreSQL with pgvector. Original source files stay in your own storage.
5. **Dream** to cluster and name brains, arrange their notes in 3D, merge eligible duplicates with provenance, and flag conflicting claims for review. The public demo has a nightly workflow. Private installations can run `pnpm dream`.
6. **Serve** ranked, source-linked notes and token proof over stdio MCP, with a dashboard for search and inspection.

[Architecture](docs/ARCHITECTURE.md) · [Dream worker](workers/dream/README.md)

## Live demo

[engram.builtbyatharva.com](https://engram.builtbyatharva.com) — synthetic demo data. Explore the brain map, inspect citations or try a preset search.

## What you get

Engram exposes five MCP tools.

| Tool            | Purpose                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `search_memory` | Find ranked, cited notes and see routing and token proof.                   |
| `list_brains`   | List brains with their searchable note counts.                              |
| `get_brain`     | Inspect a brain and its notes.                                              |
| `add_memory`    | Save a source-linked note directly.                                         |
| `ingest_source` | Import a local document or transcript from the configured import directory. |

[MCP tool contract](docs/adr/0003-mcp-contract.md)

## Quickstart

### Prerequisites

- Node.js `22.17.0` and pnpm `12.26.0` (pinned in [`.nvmrc`](.nvmrc) and [`package.json`](package.json)).
- CPython `3.13.6` for the dream worker ([worker requirements](workers/dream/pyproject.toml)).
- A dedicated PostgreSQL database with pgvector, such as PostgreSQL 17 locally or a Neon Free project. Have a `psql` client, database administrator and migration owner available.
- An OpenAI-compatible LLM endpoint for distillation and dream claim checks and naming. The [environment example](.env.example) lists configurations for Groq and Ollama.

### 1. Install

From a terminal with the pinned Node and Python versions, clone Engram.

```sh
git clone https://github.com/Ath-12/engram.git
cd engram
```

On Windows, set up the caches in [Windows notes](#windows-notes) before invoking Corepack or installing dependencies. Check the pinned pnpm version.

```sh
corepack pnpm --version
```

Check that pnpm reports `12.26.0`. If Corepack works, enable its pnpm shim with `corepack enable pnpm`. If it fails, use an installed copy of pnpm `12.26.0` and check `pnpm --version`. On Windows, Corepack `0.33.0` failed during the clean-clone smoke because its expected pnpm entrypoint was missing. The already installed pinned pnpm worked.

```sh
pnpm install --frozen-lockfile
python3.13 -m venv workers/dream/.venv
workers/dream/.venv/bin/python -m pip install --group workers/dream/pyproject.toml:test
```

### 2. Configure the local environment

Create `.env.local` in the repository root. Supply your own values for these variable names. The file is ignored by Git. Keep it private.

| Required name         | Purpose                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL_DIRECT` | Direct connection URL for the migration owner.                                                                                        |
| `DATABASE_URL`        | Runtime connection URL for the restricted `engram_app` login. Use the pooled endpoint when your database host provides one.           |
| `MODEL_CACHE_DIR`     | Absolute path to the local embedding model cache.                                                                                     |
| `ENGRAM_IMPORT_ROOT`  | Absolute path to the directory agents may import from. For this walkthrough, choose the checked-in `scripts/demo/fixtures` directory. |
| `LLM_PROVIDERS`       | Ordered names of the configured providers.                                                                                            |
| `ENGRAM_WEB_MODE`     | Select private mode for the local dashboard.                                                                                          |

Set the corresponding provider variables for your chosen provider.

| Provider | Variable names                                               |
| -------- | ------------------------------------------------------------ |
| Groq     | `GROQ_BASE_URL`, `GROQ_MODEL`, `GROQ_API_KEY`                |
| Ollama   | `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, optional `OLLAMA_API_KEY` |

`LLM_LOCAL_ONLY` can restrict Engram's provider requests to loopback endpoints. For local Ollama, also configure Ollama itself for local operation. [Environment example](.env.example) · [Privacy model](docs/PROBLEM.md#where-the-data-goes)

### 3. Bootstrap the database

Create a dedicated database owned by your migration login. Configure `psql` to connect to that database as the bootstrap administrator (using `PGHOST`, `PGPORT`, `PGDATABASE` and `PGUSER`, as applicable). Let `psql` prompt for the password.

```sh
psql -X -W -v ON_ERROR_STOP=1 --single-transaction --file db/bootstrap.sql
psql -X -W
```

At the second `psql` prompt, set the new runtime login's password with `\password engram_app`, then exit with `\q`. Supply the owner and runtime URLs in `.env.local` and run the migration command.

```sh
pnpm db:migrate
```

Wait for the migrations to complete. See the [storage guide](db/README.md#current-schema) for the current schema, privileges and upgrades.

### 4. Import and maintain a sample

With `ENGRAM_IMPORT_ROOT` pointing to the checked-in fictional fixture directory and the provider configured, run these commands from the repository root.

```sh
pnpm ingest --source-key quickstart-ceramics ceramics-field-notes.md
pnpm dream
```

Ingest should report a completed source with accepted notes. Dream publishes a new library snapshot. Small libraries can remain searchable in Inbox. The first embedding run may download the pinned model.

### 5. Open the private dashboard and search

Set `ENGRAM_WEB_MODE` to private in `.env.local`. On Node `22.17.0`, the `pnpm --filter @engram/web dev` script passed an unsupported environment-file flag to Next.js through `NODE_OPTIONS` during the smoke test. Use the workaround below from the repository root. It loads the root environment file, then starts Next.js with the inherited settings.

```sh
node --env-file=.env.local -e "require('node:child_process').spawn('pnpm --filter @engram/web exec next dev --hostname 127.0.0.1',{shell:true,stdio:'inherit'}).on('exit',code=>process.exitCode=code??1)"
```

Open the loopback address reported by the server. Visit `/search` and enter the fictional query `How are ceramic glazes tested in the fictional pottery studio?`. Inspect the returned notes, citations and both token comparisons. Open `/` to explore the brain map or the list view.

### 6. Connect your agents over MCP

Runtime requires `DATABASE_URL`, `MODEL_CACHE_DIR` and `ENGRAM_IMPORT_ROOT`, with the provider settings needed for new imports. The server reads the root `.env.local`. Use the pinned Node executable on the client's PATH.

**Codex** — add this entry to your `config.toml`, replacing the example `cwd` with the absolute repository path.

```toml
[mcp_servers.engram]
command = "node"
cwd = "/absolute/path/to/engram"
args = ["--env-file=.env.local", "--experimental-transform-types", "--no-warnings", "packages/mcp/src/index.ts"]
tool_timeout_sec = 900
```

Restart Codex and use `codex mcp list` to check registration. [Engram MCP setup](packages/mcp/README.md#register-in-codex)

**Claude Code** — from the repository root, register a local-scope stdio server.

```sh
claude mcp add --scope local --transport stdio engram -- node --env-file=.env.local --experimental-transform-types --no-warnings packages/mcp/src/index.ts
claude mcp get engram
```

[Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)

Ask a connected agent to call `search_memory` with the fictional query from step 5 and show the cited notes and token proof.

### Windows notes

Use an E: checkout and a native absolute backslash path on E: for `MODEL_CACHE_DIR`. The Windows embedding path check rejects an E: path whose drive-root separator is a forward slash. Keep caches on E: and confirm Docker Desktop's disk image is on E: if using Docker.

Set the cache paths from the repository root in PowerShell before installing dependencies.

```powershell
New-Item -ItemType Directory -Force .cache/tmp | Out-Null
$env:TEMP = "$PWD/.cache/tmp"
$env:TMP = $env:TEMP
$env:COREPACK_HOME = "$PWD/.cache/corepack"
$env:PNPM_HOME = "$PWD/.cache/pnpm-home"
$env:npm_config_cache = "$PWD/.cache/npm"
$env:PIP_CACHE_DIR = "$PWD/.cache/pip"
$env:NEXT_TELEMETRY_DISABLED = '1'
```

Use the pinned pnpm installation command above. Create and populate the worker environment.

```powershell
py -3.13 -m venv workers/dream/.venv
./workers/dream/.venv/Scripts/python.exe -m pip install --group workers/dream/pyproject.toml:test
```

The [repository working instructions](AGENTS.md#commands-update-this-section-as-the-project-grows) cover the E: setup.

**Verification.** A fresh Windows clone completed this workflow on disposable PostgreSQL using local embeddings and the repository's synthetic fixture provider. The real-provider setup and the Linux/macOS walkthrough remain unverified here.

**TODO (maintainer)** — Repeat the quickstart with your chosen real provider and verify the Linux/macOS instructions on a clean checkout.

## Token proof

Engram counts returned memory content with `o200k_base`, including citations and inline opposing claims. It compares that count with the original-source token totals for the whole searchable library and the distinct sources behind the searched brain. Transport framing and client billing are outside this measurement. [Proof calculation](docs/ARCHITECTURE.md#retrieval-and-token-proof)

The following were measured locally after running `pnpm demo:seed` and submitting the pottery preset (`How are ceramic glazes tested in the fictional pottery studio?`) to the dashboard against the checked-in synthetic demo fixtures.

| Tokens returned | Baseline       | Baseline tokens | Tokens saved | Saved |
| --------------: | -------------- | --------------: | -----------: | ----: |
|             695 | Whole library  |           5,765 |        5,070 | 87.9% |
|             695 | Searched brain |           1,006 |          311 | 30.9% |

These are demo-fixture measurements from one run. The source reference IDs are included in the token count and can vary between fresh database seeds. See the [Ship verification](evidence/EVIDENCE.md#2026-12-18--v010-release-preparation) for the command and measurement.

## Retrieval evaluation

The frozen golden set has 27 answerable queries and three expected-empty queries. Source hashes identify the frozen evaluation inputs. The v2 scorer checks cited phrase recall@5 by matching phrases with accepted source citations, tracks coverage and evaluates empty results separately. Its conservative lexical matching can miss valid paraphrases. [Evaluation methodology](eval/README.md)

**TODO (maintainer)** — Add the real-library v2 cited phrase recall@5 result with its measured commit, coverage and empty-result outcomes.

## Known limitations

- Engram is designed for a single user's library. The private dashboard is loopback-only.
- Capture is manual through the import and MCP workflows. Automatic chat capture is outside the current implementation.
- Self-hosting requires PostgreSQL with pgvector and a configured LLM endpoint for ingestion and dream maintenance.
- Retrieval is imperfect, and distilled notes can omit the subject they describe. Review citations and original material when relying on an answer.
- Hosted LLM configurations send source chunks to the configured provider during distillation and note content during dream maintenance. The [privacy model](docs/PROBLEM.md#where-the-data-goes) explains what leaves your machine.

## Security

- The public demo uses checked-in synthetic fixtures and the restricted `engram_demo_web` reader. Searches use read-only transactions. The managed-host runbook documents the remaining large-object storage risk. [Demo isolation](apps/web/README.md#synthetic-demo)
- Keep original private sources and credentials outside Git. Runtime connects as `engram_app`. Reserve the owner connection for bootstrap and migrations.
- Retrieval history stores routing and result metadata and token counts without query text. [Privacy model](docs/PROBLEM.md#where-the-data-goes)

## Contributing

Read [AGENTS.md](AGENTS.md) and the [architecture](docs/ARCHITECTURE.md). Use a feature branch, include tests for code changes, keep data synthetic and open a pull request.

With the pinned workspace and worker dependencies installed, run the checks.

```sh
pnpm lint
pnpm test
pnpm test:storage
```

The storage check needs a running Linux Docker engine. It uses a disposable PostgreSQL database and synthetic inputs. [Storage test](db/README.md#disposable-test)

## Project structure

| Path                             | Responsibility                                                        |
| -------------------------------- | --------------------------------------------------------------------- |
| [`packages/core`](packages/core) | Ingest, distillation, embeddings, storage, retrieval and token proof. |
| [`packages/mcp`](packages/mcp)   | stdio MCP server.                                                     |
| [`apps/web`](apps/web)           | Next.js dashboard and 3D brain map.                                   |
| [`workers/dream`](workers/dream) | Python dream worker.                                                  |
| [`db`](db)                       | Bootstrap and SQL migrations.                                         |
| [`eval`](eval)                   | Frozen retrieval evaluation and scorer.                               |
| [`scripts`](scripts)             | CLI, development and synthetic demo commands.                         |
| [`docs`](docs)                   | Architecture, decisions and project guides.                           |

Engram is released under the [MIT License](LICENSE).

## Release

See [CHANGELOG.md](CHANGELOG.md) and the [v0.1.0 draft release notes](docs/RELEASE-v0.1.0.md). After the release preparation PR is merged, the maintainer can use Git and an authenticated GitHub CLI to publish the source release. Confirm the working tree and merged release commit before tagging.

```sh
git switch main
git pull --ff-only origin main
git status --short
git log -1 --oneline
```

Create the tag and publish the release when ready.

```sh
git tag -a v0.1.0 -m "Engram v0.1.0"
git push origin refs/tags/v0.1.0
gh release create v0.1.0 --verify-tag --title "Engram v0.1.0" --notes-file docs/RELEASE-v0.1.0.md
```

[GitHub CLI release command](https://cli.github.com/manual/gh_release_create)
