<div align="center">

<img src="docs/assets/logo.svg" alt="Engram" width="112" height="112">

# Engram

Share notes across AI apps and trace each one back to its source.

[![CI](https://github.com/Ath-12/engram/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/Ath-12/engram/actions/workflows/ci.yml)
[![Nightly Demo Dream](https://github.com/Ath-12/engram/actions/workflows/nightly-demo-dream.yml/badge.svg?branch=main)](https://github.com/Ath-12/engram/actions/workflows/nightly-demo-dream.yml)
[![npm version](https://img.shields.io/npm/v/engram-galaxy)](https://www.npmjs.com/package/engram-galaxy)
[![MCP Registry](https://img.shields.io/badge/MCP_Registry-engram--galaxy-6355C8)](https://registry.modelcontextprotocol.io/v0.1/servers?search=engram-galaxy)
[![License: MIT](https://img.shields.io/badge/license-MIT-2563EB)](LICENSE)
[![Node.js 22.17](https://img.shields.io/badge/Node.js-22.17-339933?logo=nodedotjs&logoColor=white)](.nvmrc)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](workers/dream/pyproject.toml)
[![PostgreSQL + pgvector](https://img.shields.io/badge/PostgreSQL%20%2B-pgvector-4169E1?logo=postgresql&logoColor=white)](db/README.md)
[![MCP](https://img.shields.io/badge/MCP-stdio-475569?logo=modelcontextprotocol&logoColor=white)](packages/mcp/README.md)
[![Live demo](https://img.shields.io/badge/Live%20demo-synthetic-0F766E)](https://engram.builtbyatharva.com)
[![Built with Codex](https://img.shields.io/badge/Built%20with-Codex-6D28D9)](evidence/EVIDENCE.md)

[Demo](#live-demo) · [Quickstart](#quickstart) · [How it works](#how-it-works) · [MCP tools](#mcp-tools) · [Evidence](#built-with-codex)

</div>

<img width="100%" alt="The galaxy turns in Full view. A sample question sends an amber pulse to Customer Support. The answer shows a 30-day refund window and cites support-field-notes.md." src="docs/assets/demo.gif">

## Hit your limit in one AI? Continue in another.

| Before | With Engram |
| --- | --- |
| Open a second app and explain Windmill from scratch. | Before you run out of messages, ask the first app to **“Save a handoff for Windmill.”** Wait for confirmation. |
| Paste the project history and explain where you stopped. | Ask the second app to **“Continue Windmill from its handoff.”** |

Both apps need access to the same Engram library. Chats aren’t saved automatically. The [handoff guide](.agents/skills/engram-memory/SKILL.md) shows how to save the goal, decisions, current state and next step.

## What you get

- **Source links** let you check a note against the original passage.
- **Shared notes** carry decisions and next steps between connected apps.
- **Brains** group related notes during the dream cycle.
- **Galaxy and grid views** let you explore topics or find one by name.
- **Token proof** compares returned notes with the whole library and contributing brains.

## Live demo

[Explore the read-only sample library](https://engram.builtbyatharva.com). Choose **Try a sample question** and open a result to see its source. All the files are fictional.

The recording and screenshot show a local build. The hosted demo may differ. The recording uses in-memory search and synthetic coordinates.

<p align="center">
  <a href="https://engram.builtbyatharva.com"><img src="evidence/screenshots/2026-12-28_galaxy-1920x1080.png" alt="Twelve fictional topics in Engram’s galaxy, with a Library sidebar and controls for names, motion and Full view" width="100%"></a>
  <br><sub>Local preview of the 12-topic synthetic library.</sub>
</p>

## How it works

```mermaid
flowchart LR
    A["Files and chats"] --> B["Notes with sources"] --> C["Brains"] --> D["Any connected AI"]
```

1. Import a document or transcript, or ask a connected app to save a note.
2. Engram keeps short notes with references to the passages they came from.
3. Run the dream cycle to group related notes into topics called brains.
4. Ask a question in either app. Check the returned notes against their sources.

## Quickstart

The Model Context Protocol (MCP) is how a connected AI app asks Engram to save or find notes.

**The [npm package](https://www.npmjs.com/package/engram-galaxy) is still at 0.1.0.** The new galaxy, brain naming and note changes are available from source. The published package does not include them.

### Install the MCP server with npm

Find Engram Galaxy on [npm](https://www.npmjs.com/package/engram-galaxy) and the [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=engram-galaxy).

Use Node.js 22.17+ to run the stdio server without cloning Engram.

```sh
npm install -g engram-galaxy@0.1.0
engram-galaxy setup
engram-galaxy
```

Run setup in a terminal with the direct, non-pooled administrator URL for a dedicated PostgreSQL database with pgvector 0.7.0 or newer. Set your MCP client command to `engram-galaxy` with no arguments. [Setup and password recovery](https://github.com/Ath-12/engram/blob/main/packages/galaxy/README.md)

Agent-authored imports need no LLM key. File import is unsupported on macOS. The dream cycle, dashboard and 3D map require the full repository.

<details>
<summary><strong>Full repository setup, database, dashboard and MCP clients</strong></summary>

### Prerequisites for the full repository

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

<details>
<summary>Environment variables and provider configuration</summary>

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

Optional settings in [`.env.example`](.env.example) include `LLM_MAX_RETRY_WAIT_MS` (queued calls and retry waits), `LLM_MAX_RESPONSE_BYTES` (maximum successful provider response size) and `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS` (send neutral source labels during dream claim checks).

</details>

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

File import currently supports Windows and Linux. macOS file import is unsupported because opened-file handle verification is implemented only on Windows and Linux. [File verification](packages/core/src/open-file-path.ts)

With `ENGRAM_IMPORT_ROOT` pointing to the checked-in fictional fixture directory and the provider configured, run these commands from the repository root.

```sh
pnpm ingest --source-key quickstart-ceramics ceramics-field-notes.md
pnpm dream
```

Ingest should report a completed source with accepted notes. Dream publishes a new library snapshot. Small libraries can remain searchable in Inbox. The first embedding run may download the pinned model.

Ingest also prints how many notes this run kept and dropped, by reason. It never prints note text. For example:

```text
Notes this run | kept 41 | dropped 3 | quote_not_found 2 | clutter 1
```

A quote may differ from the source in spaces, curly or straight quote marks, hyphens and dashes, Unicode form or letter case. Engram saves the original source text. Changed words, numbers, negations and units still fail, and so does a quote that matches two places. Engram asks the provider once more for notes dropped because of their quotes, within the same limit of three attempts per provider for that chunk.

#### Organise notes into main brains

The dream names its own brains, and they change as your library grows. **Main brains are yours.** You write a list, and the dream never renames, merges or deletes them. Each note is in one main brain or in Unsorted. Notes from one file can be in several.

Apply migration `0021` with `pnpm db:migrate` first. Then copy [the made-up example](docs/main-brains.example.txt) to a folder outside the repository and write one `Name: description` per line.

| Command | What it does |
| --- | --- |
| `pnpm brains list <file>` | Compares your list with the library. Add `--run` to apply it. |
| `pnpm brains export` | Writes the notes that are not sorted yet to a private folder, in parts of about 40,000 tokens. Add `--all` for every note. |
| `pnpm brains sort <folder>` | Checks the answers in that folder. Add `--run` to apply them all at once. |
| `pnpm brains undo` | Shows the last sorting. Add `--run` to take it back. |
| `pnpm brains set --note <id> --brain "<name>"` | Moves one note by hand, at once. |
| `pnpm brains sample` | Writes 50 random notes with their main brain to a private file, for you to grade. |

- **No command calls an AI provider.** You ask a connected assistant, such as Claude, to read the exported parts and write the answers. That assistant then sees those notes.
- **Without `--run`, `list`, `sort` and `undo` change nothing.** `sort` reports unknown IDs, unknown names, repeated IDs, unclear lines and missing notes. Missing notes stay as they are. Any other problem stops the whole file.
- **A choice made by hand wins over a file.** `--replace-hand` overrides that.
- **To rename a main brain**, write `New name (was Old name): description`. Its notes stay in it.
- **Deleting a main brain never deletes notes.** They move to Unsorted. The command asks for `--delete` when the brain holds notes. If you add the brain again later, they come back.
- **The dashboard shows them too.** Each main brain with notes is one large cluster, its files and projects are the groups inside, and Unsorted is the loose band around them. An empty main brain is only in the Library list. Without main brains the galaxy shows the dream's brains as before.
- Exports, receipts and samples are in `.cache/main-brains`, which Git ignores. Delete them when you no longer need them.

#### Recover lost notes

Older imports could drop a good note because its quote differed slightly from the file. `pnpm notes:repair` looks for those notes again and adds only what is missing. Apply migration `0020` with `pnpm db:migrate` first. Imports work without it.

```powershell
pnpm notes:repair
```

Without flags it only checks. It changes nothing and calls no provider.

```text
Check only. Nothing was changed and no provider was called.
Files to repair 41 | chunks 120
Files missing or changed 1 | chunks 5
Files waiting, largest first (ID | chunks | file):
  3f2a9c1b | 18 | depot-guide.md
  c07d51e2 | 5 | crate-labels.txt (original missing or changed)
  ...
Estimated provider calls 120 to 240 | at most 360 before length rewrites
Next: pnpm notes:repair --run --max-chunks 20
One file: pnpm notes:repair --run --source 3f2a9c1b --max-chunks 20
```

Then repair a few chunks at a time:

```powershell
pnpm notes:repair --run --max-chunks 20
```

```text
Before repair: groq (api.groq.com) may receive the text of up to 20 chunks and the notes already saved from them. Embeddings run locally.
Finished chunks 20 | notes added 31 | already saved 6 | dropped 2 | quote_not_found 2
Chunks left 100 | in missing or changed files 5
Provider calls this run 27
```

To repair a single file, copy its ID from the list. An ID that matches no waiting file, or more than one, is refused before any provider call.

```powershell
pnpm notes:repair --run --source 3f2a9c1b --max-chunks 20
```

- **What it asks for:** claims someone could later search for, with every fact in the quote. It tells the provider to skip promotion, scene-setting and truisms, and that an empty answer is fine. The provider may not always follow this, so read the new notes.
- **What it repairs:** chunks of current sources that lost notes to quote matching or had no usable answer. Notes dropped as clutter, repeats or the wrong shape are not looked for on their own.
- **Files:** it finds each original under `ENGRAM_IMPORT_ROOT` by its exact content, even if the file was moved or renamed. It never edits files. Changed or missing files are counted and skipped.
- **Existing notes stay as they are.** New notes go to Inbox until the next dream. A new note is skipped if its text repeats a saved note, or if it is at least 0.90 similar to a note from the same chunk. Similar notes with different numbers or an added "not" are both kept.
- **Provider:** it uses only the first provider in `LLM_PROVIDERS`, or the first local one with `LLM_LOCAL_ONLY=true`. Imports still use the fallbacks.
- **Limits:** if the provider reaches a limit, the run stops, names the cause and keeps finished chunks. The chunk it was working on stays open, and nothing from it is saved. Run the same command later to continue. If a run is killed, its last chunk becomes available again after five minutes.
- **One try per chunk:** a finished chunk is not asked again, even if the answer was empty or unusable. The provider writes new wording, so an old note may come back in different words or not at all.

`pnpm notes:lost` shows the history and the progress. It is read-only and needs migration `0019`.

```text
Dropped notes 300 | chunks affected 125
quote_not_found 300 | chunks 125
Quote problems 300 | enough saved data to retry 0
Repaired chunks 20 | notes added 31 | dropped again 2
Chunks left to repair 105. Run pnpm notes:repair to check them.
```

The first lines never go down, because the drop history is kept. "Chunks left to repair" includes missing and changed files. Retired versions are not counted. `pnpm notes:lost` never prints IDs or file names. Neither command prints note text, quotes, paths or keys.

#### When a command stops

`pnpm ingest`, `pnpm source:correct` and `pnpm notes:repair --run` load the embedding model before they open the database or call a provider. If it cannot load, they stop and say so. Other failures are named as a database, embedding, file or unexpected error, without the raw error text.

If the original file has changed, import the new version with `pnpm source:correct` instead.

#### Check grouping before a dream

From the repository root, with the pooled app `DATABASE_URL` already set
in your shell, run either read-only command. Neither calls AI.

```powershell
pnpm dream:preview
pnpm dream:preview --sample
```

The first prints six counts in order — searchable notes, proposed nonempty
brains outside Inbox, Inbox before, Inbox after, largest non-Inbox brain
and notes that would move. The second displays **private note excerpts**
in your terminal. It samples five notes from each of ten proposed brains,
including at least five groups recovered using shared sources. It saves
nothing and refuses redirected output.

Normal `pnpm dream` now uses the same grouping. It can also merge notes,
call the configured provider and publish changes. See the [preview guide
and synthetic results](workers/dream/README.md#preview-grouping).

### 5. Open the private dashboard and search

Set `ENGRAM_WEB_MODE` to private in `.env.local`. On Node `22.17.0`, the `pnpm --filter @engram/web dev` script passed an unsupported environment-file flag to Next.js through `NODE_OPTIONS` during the smoke test. Use the workaround below from the repository root. It loads the root environment file, then starts Next.js with the inherited settings.

```sh
node --env-file=.env.local -e "require('node:child_process').spawn('pnpm --filter @engram/web exec next dev --hostname 127.0.0.1',{shell:true,stdio:'inherit'}).on('exit',code=>process.exitCode=code??1)"
```

Open the loopback address reported by the server. Visit `/search` and enter the fictional query `How are ceramic glazes tested in the fictional pottery studio?`. Inspect the returned notes, citations and both token comparisons. Open `/` to explore the brain map or the list view.

### 6. Connect your agents over MCP

Runtime requires `DATABASE_URL`, `MODEL_CACHE_DIR` and `ENGRAM_IMPORT_ROOT`. Configure an LLM provider for `ingest_source`. For imports distilled by the connected agent, use `prepare_source` and `submit_notes`. The server reads the root `.env.local`. Use the pinned Node executable on the client's PATH. [Agent-authored file imports](packages/mcp/README.md#agent-authored-file-imports)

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

<details>
<summary>Windows cache paths and worker setup</summary>

Use any absolute local drive path for `MODEL_CACHE_DIR`, such as `E:/model-cache` or `E:\model-cache`. On this development machine keep caches on E: and confirm Docker Desktop's disk image is on E: if using Docker.

pnpm, Corepack, npm and pip use the stores and caches set in your own user settings, so every checkout shares them. If your system drive is short of space, set these once for your user to folders on another drive before installing dependencies: pnpm `storeDir` and `cacheDir`, `PNPM_HOME`, `COREPACK_HOME`, npm `cache` and `PIP_CACHE_DIR`.

Then run this from the repository root in PowerShell.

```powershell
New-Item -ItemType Directory -Force .cache/tmp | Out-Null
$env:TEMP = "$PWD/.cache/tmp"
$env:TMP = $env:TEMP
$env:NEXT_TELEMETRY_DISABLED = '1'
```

Use the pinned pnpm installation command above. Create and populate the worker environment.

```powershell
py -3.13 -m venv workers/dream/.venv
./workers/dream/.venv/Scripts/python.exe -m pip install --group workers/dream/pyproject.toml:test
```

The [repository working instructions](AGENTS.md#commands-update-this-section-as-the-project-grows) cover the E: setup.

</details>

**Verification.** A fresh Windows clone completed this workflow on disposable PostgreSQL using local embeddings and the repository's synthetic fixture provider. The real-provider setup and the Linux walkthrough remain unverified here.

**TODO (maintainer)** — Repeat the quickstart with your chosen real provider and verify the Linux instructions on a clean checkout.

</details>

<details>
<summary><strong>Technical overview and dependencies</strong></summary>

## Technical overview

1. **Ingest** Markdown and plain-text files as source versions and split them into passages.
2. **Distil** useful claims into notes linked to supporting passages through a configurable LLM provider.
3. **Embed** notes and search queries locally using the pinned `Xenova/all-MiniLM-L6-v2` model.
4. **Store** notes, vectors, citations and token counts in PostgreSQL with pgvector. Original source files stay in your own storage.
5. **Dream** to cluster and name brains, arrange their notes in 3D, merge eligible duplicates with provenance, and flag conflicting claims for review. The public demo has a nightly workflow. Private installations can run `pnpm dream`.
6. **Serve** ranked, source-linked notes and token proof over stdio MCP, with a dashboard for search and inspection.

[Architecture](docs/ARCHITECTURE.md) · [Dream worker](workers/dream/README.md)

## Built with

<p align="center">
  <a href="https://nextjs.org/"><img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white"></a>
  <a href="https://threejs.org/"><img alt="three.js" src="https://img.shields.io/badge/three.js-252525?logo=threedotjs&logoColor=white"></a>
  <a href="https://www.postgresql.org/"><img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white"></a>
  <a href="https://github.com/pgvector/pgvector"><img alt="pgvector" src="https://img.shields.io/badge/pgvector-4169E1"></a>
  <a href="https://neon.com/"><img alt="Neon" src="https://img.shields.io/badge/Neon-173B35?logo=neon&logoColor=white"></a>
  <a href="https://huggingface.co/docs/transformers.js/index"><img alt="Transformers.js" src="https://img.shields.io/badge/Transformers.js-FFD21E?logo=huggingface&logoColor=black"></a>
  <a href="https://www.python.org/"><img alt="Python" src="https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white"></a>
  <a href="https://scikit-learn.org/"><img alt="scikit-learn" src="https://img.shields.io/badge/scikit--learn-F7931E?logo=scikitlearn&logoColor=black"></a>
  <a href="https://modelcontextprotocol.io/"><img alt="Model Context Protocol" src="https://img.shields.io/badge/MCP-475569?logo=modelcontextprotocol&logoColor=white"></a>
  <a href="https://vercel.com/"><img alt="Vercel" src="https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white"></a>
  <a href="https://github.com/features/actions"><img alt="GitHub Actions" src="https://img.shields.io/badge/GitHub%20Actions-2088FF?logo=githubactions&logoColor=white"></a>
</p>

[Stack and deployment profiles](docs/adr/0001-stack.md)

</details>

## MCP tools

Engram exposes eight MCP tools. Search covers the whole library unless you pass `main_brain` or `brain_id`.

| Tool            | Purpose                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `search_memory` | Return the 10 closest notes for a question, or for up to four needs of one task. |
| `read_source_passage` | Open the original file text around a note's quote. |
| `list_brains`   | Show every main brain with its description and note count, or the dream's brains if you have none. |
| `get_brain`     | List the files and projects in a main brain, or read the notes of one.      |
| `add_memory`    | Save a source-linked note directly.                                         |
| `ingest_source` | Import a local document or transcript from the configured import directory. |
| `prepare_source` | Give the connected agent the next chunks and the distillation rules. |
| `submit_notes` | Validate, embed, and save the connected agent’s notes for a chunk. |

[MCP tool contract](docs/adr/0003-mcp-contract.md)

<details>
<summary><strong>Token proof and retrieval evaluation</strong></summary>

## Token proof

Engram counts returned memory content with `o200k_base`, including citations and inline opposing claims. It compares that count with the original-source token totals for the whole searchable library and the distinct sources behind all searchable notes in the brains that supplied the top results. A source shared by two brains counts once. With an explicit `brain_id`, the second comparison covers that brain even when no note qualifies. Transport framing and client billing are outside this measurement. The dashboard and retrieval history use this count. The `search_memory` tool sends a shorter reply and counts all of it, so the two numbers are not comparable. [Proof calculation](docs/ARCHITECTURE.md#retrieval-and-token-proof)

We measured automatic search locally on the disposable synthetic demo with the pottery preset (`How are ceramic glazes tested in the fictional pottery studio?`). The ranked notes came from Ceramic Glazes.

| Tokens returned | Baseline            | Baseline tokens | Tokens saved | Saved |
| --------------: | ------------------- | --------------: | -----------: | ----: |
|             695 | Whole library       |           5,765 |        5,070 | 87.9% |
|             695 | Contributing brains |           1,006 |          311 | 30.9% |

These are demo-fixture measurements from one run. The source reference IDs are included in the token count and can vary between fresh database seeds. The recording uses a different question and fixture size.

Automatic search scores eligible notes across all brains together. Each result identifies its own brain. When no results qualify, contributing brains have zero baseline tokens and the percentage is unavailable. The demo uses the existing database and preset vectors after deployment.

## Retrieval evaluation

The frozen golden set has 27 answerable queries and three expected-empty queries. Source hashes identify the frozen evaluation inputs. The v2 scorer checks cited phrase recall@5 by matching phrases with accepted source citations, tracks coverage and evaluates empty results separately. V2 needs the exact golden sentence and will be near zero for paraphrased notes. Expected-source hit@5 shows how often a top-five note cites an accepted source. It does not establish that the answer is correct. The private worksheet lets a human check the returned notes. [Evaluation methodology](eval/README.md)

Both runs used the same library. It covered 22 questions using 14 of 16 frozen files. Two files changed after the freeze and were excluded.

| Right source in the top 5 | Before (`3dad6c3`) | Library-wide search (`f4030c7`) |
| ------------------------- | -----------------: | ------------------------------: |
| Covered questions         |     10/22 (45.45%) |                  14/22 (63.64%) |
| All answerable questions  |     10/27 (37.04%) |                  14/27 (51.85%) |

Exact cited phrase recall@5 is still 0.00%. Both runs passed 0/3 empty queries because all three returned notes.

</details>

## FAQ

**What leaves my machine?**

Embeddings are generated locally. A configured LLM provider receives source chunks during provider distillation and excerpts or claims during dream maintenance. For an agent-authored import, `prepare_source` returns raw chunk text to the connected MCP agent. Across calls, the chunks can contain the entire source. Dream claim checks can include source labels such as filenames, unless neutral labels are enabled. Hosted Postgres stores notes, vectors, citations and other library metadata, and receives task embeddings for retrieval. Original files stay in your own storage. A hosted agent or its model provider may send or store the returned MCP content off-machine. See the [privacy model](docs/PROBLEM.md#where-the-data-goes).

**Which LLM providers can I use?**

Configure an ordered list of OpenAI-compatible endpoints with `LLM_PROVIDERS`. Groq and Ollama configurations are documented in [`.env.example`](.env.example). Local Ollama with cloud features disabled and a local PostgreSQL database is a configuration to verify for sustained offline operation.

**Does it work with Claude Code and Codex?**

Both can connect to the local stdio MCP server. Follow the [agent setup](#6-connect-your-agents-over-mcp). The release-preparation smoke verified isolated Claude Code registration, Codex configuration parsing and protocol search through the MCP SDK. [Verification](evidence/EVIDENCE.md#2026-12-18--v010-release-preparation)

**Is the demo data real?**

The public demo uses checked-in fictional sources in a separate database. It offers preset searches and read-only inspection. [Synthetic demo setup](apps/web/README.md#synthetic-demo)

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

## Roadmap

The following are future directions and are not built yet.

| Planned capability                | Status    |
| --------------------------------- | --------- |
| Automatic chat capture            | Not built |
| One-command setup                 | Not built |
| Hosted version for user libraries | Not built |

[Project backlog](docs/BACKLOG.md)

## Built with Codex

Engram was developed with Codex through product planning, architecture, implementation, testing, review, documentation and deployment preparation. The [evidence pack](evidence/EVIDENCE.md) records prompts, decisions, tests, commits, screenshots and Atharva's own judgement throughout the project.

## Contributing

Read [AGENTS.md](AGENTS.md) and the [architecture](docs/ARCHITECTURE.md). Use a feature branch, include tests for code changes, keep data synthetic and open a pull request.

With the pinned workspace and worker dependencies installed, run the checks.

```sh
pnpm lint
pnpm test
pnpm test:storage
```

The storage check needs a running Linux Docker engine. It uses a disposable PostgreSQL database and synthetic inputs. [Storage test](db/README.md#disposable-test)

<details>
<summary><strong>Project structure</strong></summary>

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

</details>

## Release

See [GitHub Releases](https://github.com/Ath-12/engram/releases), the [v0.1.0 release notes](docs/RELEASE-v0.1.0.md) and the [changelog](CHANGELOG.md).

## License

Engram is released under the [MIT License](LICENSE).
