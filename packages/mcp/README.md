# Engram stdio MCP server

Engram exposes `search_memory`, `read_source_passage`, `list_brains`, `get_brain`, `add_memory`, `ingest_source`, `prepare_source`, and `submit_notes` to local MCP clients.

## Search replies

`search_memory` takes one of these:

- `query`: one search text, used as it is. Add `brain_id` to search one brain.
- `needs`: 2 to 4 short texts, each with an optional `brain_id`. Each is searched on its own, so a strong subject cannot push out a weak one.

The tool description asks agents to use `needs` in two ways:

- **One question:** 2 to 4 different wordings of it, phrased the way the source might say it.
- **A task that needs several things:** one question per thing, as in the example below.

If the notes don't clearly answer, the agent searches once more with new wording and then says what was not found.

`k` is the total number of notes, 10 by default and 20 at most. Needs take turns to fill the places. A need that runs out of notes leaves its places to the others, and a note that two needs found takes one place.

```json
{
  "needs": [
    { "query": "How do I open an email to a new client?" },
    { "query": "Which projects have I finished for clients?" },
    { "query": "How long does a landing page take me?" }
  ]
}
```

The reply is one text:

```text
4 closest notes, 223 tokens. Whole library: 90000 tokens.
Need 1: 3 closest notes. Need 2: 1 closest note. Need 3: 1 closest note.
# Cold email lessons.txt
## 1:02-1:30
- 5f0c1a2b (1) Open with one detail from the client's own site.
## 5:05-5:31
- e2b6f810 (1) Keep the first email under 120 words and ask one question.
# Past projects.md
## Hollin Yoga
- 77ab01de (1,2) Built a booking site for Hollin Yoga. Bookings rose by a third.
## How long work takes
- 0d3e9c44 (3) A landing page takes two weeks.
  contradicts c81d22f0 in "2025 plan.md", "Schedule": A landing page takes three weeks.
These are the closest notes and may not contain the answer. If they do not, say so.
```

- `#` is a file and `##` a heading, time or place in it. A note line has the first 8 characters of its ID, the needs it serves, and its text.
- A need without notes says `nothing found`. That is rare, because the similarity cutoff is low. **Closest notes are not answers**, so check whether they answer the question and are about the same thing.
- A note with several sources has a `sources:` line with a chunk ID for each. `read_source_passage` accepts these short IDs.
- `contradicts` gives the other claim, or says that it is outside the chosen brain.
- Line breaks in notes and names are removed, so stored text cannot start a line that looks like another note or file.
- The token count covers the whole reply. Each call writes one row to the retrieval history, whatever the number of needs. That row uses the full format's count, so the two numbers differ.

Pass `full: true` with `query` for debugging. It returns JSON with scores, ranks, byte positions, routing and `search_id`. Its `tokens_returned` counts only note text, citations and contradictions. It does not work with `needs`.

Clients that read JSON fields from a normal search must switch to the text or pass `full: true`. The tool no longer has an output schema.

## Main brains

Main brains are a short list that the person wrote. [Set them up](../../README.md#organise-notes-into-main-brains) with `pnpm brains`. They add three steps, each a small text:

1. `list_brains` shows the whole library: each main brain with its number of notes and what it holds. The made-up list of 25 costs 513 tokens.

   ```text
   2 main brains, 57 notes.
   - Garden planning (41): beds, sowing times and what grew well each year
   - My projects (12): what I built, one group per project
   - Unsorted (4): not sorted yet, or fits no main brain
   To see the files and projects in one, call get_brain with its name. To search one, pass main_brain. Otherwise search everything.
   ```

2. `get_brain` with `main_brain` lists its files and projects with note counts, largest first, 50 at a time. Notes saved with `add_memory` are grouped by their `source_label`, whatever its capitals and spaces. So one project is one group if every note has the project's name as its label.
3. `get_brain` with `main_brain` and `group` returns the notes of that file or project in order, at most 40 at a time. An unknown name returns the five closest names. A name that several share returns `ambiguous_group` with the names to choose from.

**Searching everything stays the default.** Pass `main_brain` to `search_memory`, at the top or inside a need, only when it is clear where the answer is. An earlier test lost answers when a brain was chosen without a clear clue. `Unsorted` works as a name everywhere.

`add_memory` takes `main_brain`, and each note in `submit_notes` can have its own. Without it, a note is Unsorted. The reply says where the notes are. An unknown name saves nothing and returns `unknown_main_brain` with the valid names. A later sorting can correct a choice made this way.

**For existing clients:** nothing changes while there are no main brains, except that `list_brains` and `get_brain` no longer declare an output schema. Once they exist, `list_brains` returns the text. Pass `automatic: true` for the JSON list of brains that the dream made. `brain_id` works as before.

## Opening a source

Call `read_source_passage` with a `note_id`, short or full, to read the original text around a note's quote. It returns up to 300 tokens by default and 800 at most (`max_tokens`). Pass `source_id` or `chunk_id` to choose between several citations. The text comes from your file at the time of the call, and Engram does not save it. The connected agent's host or model provider may process or retain it. If the file is missing or has changed since the import, the tool returns `source_unavailable`. Notes written by hand return `no_original_file`. If two notes share a short ID, it returns `ambiguous_id`. Pass the full ID from a `full: true` search.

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
2. Submit chunks in ordinal order. For each chunk, pass `source_id`, `chunk_id`, the same `relative_path`, and `notes` to `submit_notes`. Each entry has `text` and `supportingQuote`, and optionally `main_brain`. Submit `[]` for a chunk with no reusable claim.
3. On `invalid_notes`, correct the listed note indexes and resubmit the whole batch. Quotes must match uniquely in the chunk. Whitespace, quote marks, hyphens and dashes, Unicode form and letter case may differ. Use whole words and keep units exact. A note must fit 256 MiniLM word pieces. A submission accepts up to 20 notes with up to 4,096 UTF-16 code units for each note text and 16,384 for each quote.
4. On `retry_prepare`, refresh progress and use the current chunk IDs. `already_complete` means the chunk was committed before this submission. After an interruption, repeat `prepare_source` with the same key, path, and unchanged file. The source becomes searchable when its last chunk completes and Engram publishes it.

Engram uses local embeddings and records the author as `connected-agent` with model `unknown`. These two tools make zero calls to configured distillation providers. The CLI and `ingest_source` can also finish pending chunks of the same source version.
