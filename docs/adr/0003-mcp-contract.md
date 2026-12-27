# ADR 0003 · MCP tool contract

- Status: Accepted
- Date: 2026-12-05

## Decision

Expose seven tools over stdio through `packages/mcp`. The dashboard and MCP use the same core operations for the private library. Keep descriptions short because agents carry them in context. Declare schemas for inputs and successful structured outputs. Keep operational output on stderr so stdout carries MCP messages. [Architecture](../ARCHITECTURE.md) · [MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)

## Tools

| Name | Agent-visible description | Inputs | Successful output |
| --- | --- | --- | --- |
| `search_memory` | Find source-linked notes for a task. | `query`, optional `brain_id`, optional `k` (integer 1–20, default 5) | `search_id`, `brain`, `route`, `notes`, `proof`, and `empty_reason` when empty. |
| `list_brains` | List searchable brains. | Optional `cursor`, optional `limit` | `brains` with summaries and searchable note counts, plus `next_cursor`. |
| `get_brain` | Inspect a brain and its notes. | `brain_id`, optional `cursor`, optional `limit` | `brain`, a page of searchable `notes` with citations and open flags, and `next_cursor`. |
| `add_memory` | Save one source-linked note. | `text`, `source_label`, `request_id`, optional `locator` | `note_id`, `source_id`, `chunk_id`, and `brain_id`. |
| `ingest_source` | Import a local document or transcript. | `source_key`, `relative_path` | `source_id`, `status`, `completed_chunks`, `note_count`, and `reused`. The ID identifies a source version. |
| `prepare_source` | Preview source chunks for distillation by the connected agent. | `source_key`, `relative_path` | `source_id`, `status` (`ready`, `busy`, or `complete`), `completed_chunks`, `note_count`, `distillation_rules`, and up to three `chunks` with `chunk_id`, `ordinal`, `text` and untrusted `context` (a `title` and optional `heading`). Only chunk text can support a quote. |
| `submit_notes` | Validate and save the connected agent’s notes for one source chunk. | `source_id`, `chunk_id`, `relative_path`, and `notes` with `text` and `supportingQuote` | `source_id`, `status` (`processing` or `complete`), `completed_chunks`, `note_count`, and `chunk_status` (`completed`, `already_complete`, or `retry_prepare`). |

## Result fields and behavior

- **Brain and route.** A brain has `id`, `name`, `summary`, and `searchable_note_count`. Without `brain_id`, return `brain: null` and `route: { mode: "automatic", reason: "Searched all brains." }` for hits and misses. With `brain_id`, return the selected brain and the existing explicit route, including for an empty brain. Both modes omit `centroid_similarity`. Use `empty_reason` to explain an empty result.
- **Notes and citations.** Each note has `id`, `text`, `source_references`, and `open_contradictions`. Each reference gives `source_id`, `source_label`, `chunk_id`, and a passage locator with a timestamp range when available. An open contradiction supplies its flag ID. Include the other claim's text, active references, and the rationale when that claim is searchable in scope, including across brains in automatic mode. The private review view can inspect the full flag in history. For search, each note also has `rank`, `similarity`, `rerank_score`, `brain_id`, `brain_name`, and `route_reason`. `similarity` is that note's raw cosine similarity to the query. `get_brain` has no query-specific scores.
- **Proof.** `proof` includes `tokenizer`, `tokens_returned`, `whole_library_baseline`, and exactly one secondary baseline. Automatic results use `contributing_brains_baseline`. Explicit results keep `searched_brain_baseline`. Clients must read the route mode before choosing the secondary field. Count each distinct eligible source behind all searchable notes in the contributing brains once, using only the final ranked hits to select brains. Empty automatic results contribute zero baseline tokens. Each baseline contains `tokens`, signed `tokens_saved`, and `percent_saved`, which is null for zero tokens. Count the deterministic serialization of the returned note text, source references, and inline disagreement content. The proof measures memory content across clients. MCP framing and compatibility copies of structured results are outside the comparison. [Token proof](../ARCHITECTURE.md#retrieval-and-token-proof)
- **Pagination.** IDs and cursors are opaque strings. Use stable ordering within a page. A null `next_cursor` ends the list. Validate cursor scope and pagination limits server side.
- **Manual note creation.** Validate a short one-idea note before embedding, create a manual source and chunk, and publish to `Inbox`. Repeating the same `request_id` and payload returns the existing IDs. A reused ID with a different payload is an input error.
- **File ingest.** Accept Markdown and plain text beneath the configured import directory. Resolve the real path and check containment before reading, including for symlinks. Repeating an import of the same source version resumes pending work or returns the completed counts. Return the current state as `processing` or `complete` when successful. On a resumable failure, include the source ID when known so the caller can identify the interrupted import.
- **Agent-authored file ingest.** Preview returns raw chunk text and reserves no chunks. Submit in order against the unchanged file. Validation errors include affected note indexes and reject the batch. An empty list completes the chunk. The CLI and agent share a time-limited claim, and publication waits for all chunks. [Agent workflow, limits, and privacy](../../packages/mcp/README.md#agent-authored-file-imports)
- **Errors.** Use MCP tool errors with concise codes for invalid input, an unknown ID, a provider outage, or ingest failure. Include whether an ingest failure is retryable. An empty valid search is a successful result. Keep upstream credentials and absolute local paths out of responses.

## Acceptance check

Connect two independent stdio clients to the same private library. Discover all seven tools, import a source with one client, and retrieve a cited note with the other. Confirm the explanation and both proof comparisons match the dashboard for the same task. Exercise explicit empty-brain selection, manual request replay, file path containment, and an agent-authored import with provider calls disabled. [Core backlog](../BACKLOG.md#core--due-december-14-2026)
