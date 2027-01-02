# Changelog

## Unreleased

The published npm package remains at 0.1.0 and excludes these unreleased changes.

- [#55](https://github.com/Ath-12/engram/pull/55) Compared search strategies on a frozen synthetic benchmark. Kept the existing ranking and cutoff.
- [#56](https://github.com/Ath-12/engram/pull/56) Added title and heading context during import, filtered standalone clutter and retained citations for identical notes in overlapping passages.
- [#57](https://github.com/Ath-12/engram/pull/57) Reserved part of the dream budget for missing names, prioritised temporary names and hid empty automatic brains from lists.
- [#58](https://github.com/Ath-12/engram/pull/58) Added the layered galaxy, a travelling search pulse, readable fallback names, an Unsorted notes ring, file browsing and a guided tour.
- [#59](https://github.com/Ath-12/engram/pull/59) Expanded the fictional demo to twelve topics and documented handoffs between apps. Added controls for names, Library and Full view, a searchable grid of brains and recovery when 3D graphics are unavailable.
- [#62](https://github.com/Ath-12/engram/pull/62) Matched quotes that differ from the source only in form, retried dropped quotes once, printed kept and dropped counts after imports and added `pnpm notes:lost` with migration `0019`.
- Added `pnpm notes:repair`, which adds notes lost before #62 without changing existing ones, with migration `0020`. `pnpm ingest` and `pnpm source:correct` now name the provider limit that stopped them.
- Made the `pnpm notes:repair` prompt choosier, listed the waiting files, added `--source` to repair one file and limited repair to the first provider. Import, correction and repair now check the embedding model first and name the kind of error that stopped them.
- Added the read-only MCP tool `read_source_passage`, which opens the original text around a note's quote. It found more answers than more notes did in a [frozen public test](eval/source-reading/RESULTS.md).
- **Breaking for MCP clients:** `search_memory` returns 10 notes by default as one short text, without JSON fields or an output schema. Notes are grouped under their file, with 8-character IDs that `read_source_passage` accepts. Pass `full: true` for the earlier fields. On [public questions](eval/task-search/RESULTS.md), 10 notes cost 433 tokens on average. Five notes in the earlier format cost 1,256.
- `search_memory` accepts `needs`: 2 to 4 questions for one task, searched separately in one call. It covered 29 of 31 needs in [twelve made-up tasks](eval/task-search/RESULTS.md), against 22 for one search with the whole task.
- The `search_memory` description and the `engram-memory` skill now ask agents to pass 2 to 4 wordings of one question in `needs`, and to search once more before they say that something was not found. The search itself is unchanged.
- Added **main brains** that you name, describe and order in a list file, above the brains that the dream makes. `pnpm brains` applies the list, exports notes for sorting, checks and applies the answers, undoes the last sorting and writes a sample to grade. It needs migration `0021` and calls no AI provider. [Guide](README.md#organise-notes-into-main-brains)
- Once main brains exist, `list_brains` returns them as one short text, and `automatic: true` gives the earlier JSON. `get_brain` takes `main_brain` to list its files and projects, and `group` to read the notes of one. `search_memory`, `add_memory` and `submit_notes` accept `main_brain`. Without main brains, replies are unchanged, but `list_brains` and `get_brain` no longer declare an output schema.
- Added `pnpm library:counts`, a read-only count of searchable notes, and of the notes and files in Devanagari.

## v0.1.0

Initial release of the npm server and full repository.

### Ingest and storage

- PostgreSQL and pgvector schema, transactional migrations and restricted runtime roles. [#8](https://github.com/Ath-12/engram/pull/8)
- Markdown and plain-text ingestion, passage chunking, timestamp and byte-offset provenance, and resumable source versions. [#10](https://github.com/Ath-12/engram/pull/10), [#16](https://github.com/Ath-12/engram/pull/16), [#17](https://github.com/Ath-12/engram/pull/17)
- Ordered LLM provider fallback, validated distillation with citations, and pinned local TypeScript embeddings. [#12](https://github.com/Ath-12/engram/pull/12), [#13](https://github.com/Ath-12/engram/pull/13), [#15](https://github.com/Ath-12/engram/pull/15)
- Source retirement and correction with retained history. [#22](https://github.com/Ath-12/engram/pull/22)

### Search and agent integration

- `prepare_source` and `submit_notes` let a connected MCP agent distil a file with its own model. Engram checks quotes, resumes checkpointed chunks, and embeds notes locally. [Agent-authored file imports](packages/mcp/README.md#agent-authored-file-imports) [#49](https://github.com/Ath-12/engram/pull/49)
- Library-wide search ranks notes across brains and reports each hit’s brain and citations. Supply `brain_id` for a scoped search. [#50](https://github.com/Ath-12/engram/pull/50)
- `engram-galaxy@0.1.0` packages the seven stdio tools, database setup and existing migrations. The model cache accepts any absolute local drive path. [#51](https://github.com/Ath-12/engram/pull/51)
- Citations and token comparisons against the whole searchable library and contributing brains. Query text is excluded from retrieval history. [#18](https://github.com/Ath-12/engram/pull/18), [#19](https://github.com/Ath-12/engram/pull/19)
- Stdio MCP tools for search, brain browsing, direct note creation and file ingestion. [#20](https://github.com/Ath-12/engram/pull/20)
- Hybrid retrieval candidate selection retains notes that could enter the requested top results after reranking. [#40](https://github.com/Ath-12/engram/pull/40)

### Dream maintenance

- Keep completed work when a provider fails and validate generated brain names. [#45](https://github.com/Ath-12/engram/pull/45)
- Atomic dream snapshots, duplicate merging with lineage, and contradiction flags for human review. [#23](https://github.com/Ath-12/engram/pull/23), [#24](https://github.com/Ath-12/engram/pull/24), [#25](https://github.com/Ath-12/engram/pull/25)
- Grounded merge checks, embedding-revision validation and privacy safeguards for source labels. [#27](https://github.com/Ath-12/engram/pull/27), [#30](https://github.com/Ath-12/engram/pull/30)
- Named brains, centroids and 3D note layouts. [#31](https://github.com/Ath-12/engram/pull/31), [#33](https://github.com/Ath-12/engram/pull/33)

### Dashboard and synthetic demo

- Demo request accounting, dense map rendering, command handling and per-run import counts. [#47](https://github.com/Ath-12/engram/pull/47)

- Mobile demo layout and map framing. [#48](https://github.com/Ath-12/engram/pull/48)
- Local search dashboard with citations and token proof, and an interactive 3D brain map with note inspection. [#34](https://github.com/Ath-12/engram/pull/34), [#35](https://github.com/Ath-12/engram/pull/35)
- Synthetic public demo with guarded seeding, a restricted reader role and preset searches. Managed-host provisioning supports the isolated demo. [#36](https://github.com/Ath-12/engram/pull/36), [#37](https://github.com/Ath-12/engram/pull/37)
- Scheduled synthetic-demo dream workflow. [#38](https://github.com/Ath-12/engram/pull/38)
- Map navigation, label readability and adaptive rendering improvements. [#39](https://github.com/Ath-12/engram/pull/39)

### Evaluation and developer workflow

- Source hit@5 evaluation and a before/after comparison for library-wide retrieval. [#46](https://github.com/Ath-12/engram/pull/46), [#50](https://github.com/Ath-12/engram/pull/50)
- Pinned workspace and worker setup, automated checks and disposable PostgreSQL integration tests. [#7](https://github.com/Ath-12/engram/pull/7), [#8](https://github.com/Ath-12/engram/pull/8)
- Frozen golden retrieval set, v2 cited phrase scorer and explicit evaluation coverage reporting. [#6](https://github.com/Ath-12/engram/pull/6), [#29](https://github.com/Ath-12/engram/pull/29)
- Database and synthetic quickstart documentation. [#28](https://github.com/Ath-12/engram/pull/28)
