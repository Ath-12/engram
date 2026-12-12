# Engram

Ingest once. Retrieve by task. Prove the savings.

## First ten minutes

Run the synthetic walkthrough from the repository root. It starts a disposable PostgreSQL 17 database with pgvector, applies the current schema, and exercises retrieval through two stdio MCP clients. It uses synthetic notes, embeddings, and provider replies.

1. Have Node `22.17.0`, pnpm `12.26.0`, CPython `3.13.6`, and a running Linux Docker engine. Follow the [workspace and worker setup](AGENTS.md#commands-update-this-section-as-the-project-grows) to install dependencies. On Windows, check the [Docker disk location](db/README.md#disposable-test) before running the fixture.
2. Run `pnpm test:storage`. The fixture needs no environment variables. Look for `MCP stdio passed` and `synthetic evaluation passed` in the output. The walkthrough asserts these examples and removes its database when finished.

| Example | Expected result |
| --- | --- |
| Search `specific outreach subject lines` | `Inbox` returns “Keep outreach subject lines specific to the recipient.” The citation points to `transcript.txt` at `00:02.250`–`00:04.000`. |
| Repeat the search in the empty fixture brain | No notes and a reason explaining that the brain has no searchable notes. |
| Search `outreach template` before and after retiring the replacement source | Before retirement the corrected note cites the replacement. After retirement the note and its citation disappear and the searched-brain baseline falls. |

The [MCP fixture](packages/mcp/test/stdio-checks.ts) records the exact queries and assertions.

The proof meter counts returned memory content, including citations and inline opposing claims. It excludes MCP transport copies and client billing. It compares the returned count with the original-source token totals for the whole searchable library and for the searched brain. For example, returning 120 tokens against a 1,000-token library saves 880 tokens (88%). Against an 80-token brain, the same result saves −40 tokens (−50%), an increase of 40 tokens. [Proof calculation](docs/ARCHITECTURE.md#retrieval-and-token-proof)

For your own library, follow the [database setup through the current migration](db/README.md#current-schema) and [register the MCP server](packages/mcp/README.md#register-in-codex). Configure `DATABASE_URL_DIRECT` for migrations, `DATABASE_URL` for runtime, `MODEL_CACHE_DIR` for local embeddings, and `ENGRAM_IMPORT_ROOT` for imports. To ingest files, configure `LLM_PROVIDERS` and the selected provider's settings. Groq uses `GROQ_BASE_URL`, `GROQ_MODEL`, and `GROQ_API_KEY`. Ollama uses `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, and optionally `OLLAMA_API_KEY`. Keep connection strings and API keys in the ignored `.env.local` file.
