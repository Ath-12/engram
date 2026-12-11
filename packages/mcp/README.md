# Engram stdio MCP server

Engram exposes `search_memory`, `list_brains`, `get_brain`, `add_memory`, and `ingest_source` to local MCP clients. Search returns source references, the reason the brain was selected, and token comparisons against the whole library and the selected brain.

## Register in Codex

Install the workspace dependencies using the repository's pinned Node and pnpm versions. The database needs the [Engram bootstrap and migrations through 0006](../../db/README.md#applying-migrations-later).

Set these required variables:

- `DATABASE_URL` is the pooled Postgres connection for `engram_app`. Put it only in the local, ignored `.env.local`.
- `MODEL_CACHE_DIR` is an absolute model-cache directory on E: on Windows.
- `ENGRAM_IMPORT_ROOT` is the directory from which agents may import Markdown and plain text. Set it to the intended directory on E:.
- `LLM_PROVIDERS` and the corresponding provider endpoint and model settings are required for new file ingestion. Put any provider keys only in `.env.local`. See the root `.env.example` for setting names.

Add the following to your Codex `config.toml` and adjust the paths. `node` must resolve to the pinned Node version on Codex's PATH. The TOML example contains only non-secret settings. Leave `DATABASE_URL` and provider keys out of both the TOML `env` and `env_vars` settings.

```toml
[mcp_servers.engram]
command = "node"
cwd = "E:/Projects/Engram"
args = ["--env-file=.env.local", "--experimental-transform-types", "--no-warnings", "packages/mcp/src/index.ts"]
tool_timeout_sec = 900

[mcp_servers.engram.env]
MODEL_CACHE_DIR = "E:/model-cache"
ENGRAM_IMPORT_ROOT = "E:/engram-data"
```

Restart Codex and run `codex mcp list` to check registration. Startup configuration errors appear on stderr with the setting name. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#configure-with-configtoml)

## Long imports and retrying

`ingest_source` imports into Inbox. It accepts a source key and a relative path under `ENGRAM_IMPORT_ROOT`. Importing can take minutes when a provider is rate-limited. The example allows 15 minutes for a tool call. A client timeout ends the wait, and a running server can still be working.

If an import is interrupted, repeat the call with the same key, relative path, and unchanged file. Engram skips committed chunks of that source version. If work is still claimed, the repeated call can return `processing`. Retry after the claim expires or the other call finishes. A completed version returns its existing counts with `reused: true`. An ingest error reports whether it is retryable and includes the source ID when it is known.
