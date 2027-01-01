# Engram stdio MCP server

Engram exposes `search_memory`, `read_source_passage`, `list_brains`, `get_brain`, `add_memory`, `ingest_source`, `prepare_source`, and `submit_notes` to local MCP clients.

## Search replies

`search_memory` returns the 10 best notes (`k` can be 1 to 20). Omit `brain_id` to rank notes across the library, or pass it to search one brain.

```json
{
  "notes": [
    {
      "id": "5f0c…",
      "text": "The hall costs 40 per hour.",
      "sources": [{ "label": "venue-call.txt", "time": "1:02-1:30" }]
    }
  ],
  "proof": {
    "tokens_returned": 87,
    "whole_library_tokens": 90000,
    "contributing_brains_tokens": 20000
  }
}
```

- A source can also have a `heading`, or the `locator` of a note written by hand. When a note has several sources, each has a `chunk_id` for `read_source_passage`.
- `open_contradictions` appears only when there are any. It gives the other claim's ID, text and sources, or `outside_search` when that claim is outside the chosen brain.
- `brain` names the chosen brain. An empty result explains itself in `empty_reason`.
- `tokens_returned` counts the whole reply, including the proof. Compare it with `whole_library_tokens` first. The second number covers the brains that supplied notes, or the chosen brain (`searched_brain_tokens`).

Pass `full: true` for debugging. It returns the earlier format with scores, ranks, byte positions, routing and `search_id`. Its `tokens_returned` counts only note text, citations and contradictions, so never compare it with the compact count.

Agents that read `source_references` or `whole_library_baseline` from a search must switch to the new fields or pass `full: true`. `get_brain` is unchanged.

## Opening a source

Call `read_source_passage` with a `note_id` to read the original text around a note's quote. It returns up to 300 tokens by default and 800 at most (`max_tokens`). Pass `source_id` or `chunk_id` to choose between several citations. The text comes from your file at the time of the call, and Engram does not save it. The connected agent's host or model provider may process or retain it. If the file is missing or has changed since the import, the tool returns `source_unavailable`. Notes written by hand return `no_original_file`.

## Register in Codex

Install the workspace dependencies using the repository's pinned Node and pnpm versions. Apply the [Engram bootstrap and current schema](../../db/README.md#current-schema) before starting the MCP server.

Set these required variables:

- `DATABASE_URL` is the pooled Postgres connection for `engram_app`. Put it only in the local, ignored `.env.local`.
- `MODEL_CACHE_DIR` is an absolute model-cache directory. On Windows, use any absolute local drive path, such as `E:/model-cache` or `E:\model-cache`.
- `ENGRAM_IMPORT_ROOT` is the directory from which agents may import Markdown and plain text. Set it to the intended directory.
- `LLM_PROVIDERS` and the corresponding endpoint and model settings are required for provider-backed ingestion with `ingest_source`. Agent-authored imports work with the three settings above. Put any provider keys only in `.env.local`. See the root `.env.example` for setting names.

Add the following to your Codex `config.toml` and adjust the working directory. `node` must resolve to the pinned Node version on Codex's PATH. Supply the required settings in the ignored root `.env.local`. Leave database URLs and provider keys out of both the TOML `env` and `env_vars` settings.

```toml
[mcp_servers.engram]
command = "node"
cwd = "E:/Projects/Engram"
args = ["--env-file=.env.local", "--experimental-transform-types", "--no-warnings", "packages/mcp/src/index.ts"]
tool_timeout_sec = 900
```

Restart Codex and run `codex mcp list` to check registration. Startup configuration errors appear on stderr with the setting name. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#configure-with-configtoml)

For Claude Code, see the [quickstart registration command](../../README.md#6-connect-your-agents-over-mcp).

## Long imports and retrying

`ingest_source` imports into Inbox. It accepts a source key and a relative path under `ENGRAM_IMPORT_ROOT`. Importing can take minutes when a provider is rate-limited. The example allows 15 minutes for a tool call. A client timeout ends the wait, and a running server can still be working.

If an import is interrupted, repeat the call with the same key, relative path, and unchanged file. Engram skips committed chunks of that source version. If work is still claimed, the repeated call can return `processing`. Retry after the claim expires or the other call finishes. A completed version returns its existing counts with `reused: true`. An ingest error reports whether it is retryable and includes the source ID when it is known.

## Agent-authored file imports

`prepare_source` sends the unredacted text of up to three chunks to the connected agent. Over a complete import these chunks may contain the whole file. The agent host or model provider may send or retain the text outside the machine. Import only a file the user has authorized the connected agent to read.

1. Call `prepare_source` with a stable `source_key` and a `relative_path` to a UTF-8 Markdown or text file under `ENGRAM_IMPORT_ROOT`. When the result is `ready`, follow the returned rules and treat the chunk text as source data. When it is `busy`, give the other import time to complete or its lease time to expire.
2. Submit chunks in ordinal order. For each chunk, pass `source_id`, `chunk_id`, the same `relative_path`, and `notes` to `submit_notes`. Each entry has exactly `text` and `supportingQuote`. Submit `[]` for a chunk with no reusable claim.
3. On `invalid_notes`, correct the listed note indexes and resubmit the whole batch. Quotes must match uniquely in the chunk. Whitespace, quote marks, hyphens and dashes, Unicode form and letter case may differ. Use whole words and keep units exact. A note must fit 256 MiniLM word pieces. A submission accepts up to 20 notes with up to 4,096 UTF-16 code units for each note text and 16,384 for each quote.
4. On `retry_prepare`, refresh progress and use the current chunk IDs. `already_complete` means the chunk was committed before this submission. After an interruption, repeat `prepare_source` with the same key, path, and unchanged file. The source becomes searchable when its last chunk completes and Engram publishes it.

Engram uses local embeddings and records the author as `connected-agent` with model `unknown`. These two tools make zero calls to configured distillation providers. The CLI and `ingest_source` can also finish pending chunks of the same source version.
