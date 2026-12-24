# Engram build backlog

## Core · Due December 14, 2026

**Done when** one MCP client ingests a transcript and a second client retrieves a source-linked note from it, sees why its brain was selected, and gets correct token savings against both baselines.

| ID | Milestone | One-PR task and acceptance check |
| --- | --- | --- |
| T01 | Core | **Scaffold · Playbook P5.** Set up the pnpm workspace, strict TypeScript, test, lint, and CI commands. Verify all commands on a clean checkout. |
| T02 | Core | **Golden set · Playbook P4.** Define sample tasks, relevant source-linked claims, and the cited phrase recall@5 scorer. Check the scorer against hand-calculated results. The golden set can be authored before T01 so the playbook can run P4 before P5. |
| T03 | Core | **Portable storage.** Add SQL migrations for sources, chunks, notes, and provenance. Apply them to fresh Postgres with pgvector. Verify the runtime role can ingest and search while schema changes require the migration role. |
| T04 | Core | **Corpus ingest and chunking.** The inventory lists **10 Markdown and 6 plain-text files**. Those are the two Core formats. The inventory script scans those formats specifically, so the report cannot establish whether other files exist outside its 16 rows. Test UTF-8, headings, transcript timestamps, and original token counts. Target 600 tokens per chunk, cap at 800 including up to 80 tokens of overlap. [Corpus inventory](DATA.md) |
| T05 | Core | **LLM provider switch.** Read provider order, base URL, and model from the environment. Test Groq rate limiting, bounded retry, configured Ollama fallback, and failure with external calls disabled in the local-only profile. |
| T06 | Core | **Distillation with citations.** Produce one idea per note in 1–3 self-contained sentences. Verify that two ideas yield two notes, qualifications survive, empty passages yield none, and a fabricated supporting quote fails validation. |
| T07 | Core | **Local TypeScript embeddings.** Pin `all-MiniLM-L6-v2` and store normalized 384-dimensional vectors. Its default **256-word-piece** input limit suits short notes. Count each note with the model tokenizer, including special tokens, before embedding. If a distilled note exceeds the limit, re-distil it once with its evidence and qualifications preserved. If it still exceeds the limit, flag the chunk for review. For an oversized manual note, return a length error so the author can revise it. Test inputs at 256 and 257, including one with a crucial qualifier at the end. [Model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2#intended-uses) |
| T08 | Core | **Resumable ingest and manual notes.** Connect chunking, distillation, embedding, and storage. Publish completed notes to `Inbox` immediately. Verify duplicate requests, interrupted imports, and ingesting a second file without reprocessing the first. |
| T09 | Core | **Brain-scoped search.** Embed the query, select an explicit brain or route by centroid, then rerank within that brain. Test cold-email routing, explicit empty results, and each note’s own similarity and route explanation. Report P4 cited phrase recall@5 on every build from this PR onward. |
| T10 | Core | **Token proof meter and retrieval logs.** Count returned memory content with citations and count each eligible original source once per baseline. Verify that 400 tokens returned saves **98%** against 20,000 and **90%** against 4,000. Cover overlap, unmatched notes in the searched brain, zero denominators, and increases. |
| T11 | Core | **Initial stdio MCP tools.** Expose `search_memory`, `list_brains`, `get_brain`, `add_memory`, and `ingest_source`. Run the two-client acceptance check above through actual MCP connections. |

**December 14 cut line.** T01–T11 must pass end to end. Exact vector search and the `Inbox` brain are sufficient for this milestone.

## Signature · Due December 21, 2026

**Done when** the nightly cycle produces inspectable results, retirement survives the next run, and a judge can open a public link to search a sample brain, inspect a citation, compare both baselines, and explore the 3D map.

| ID | Milestone | One-PR task and acceptance check |
| --- | --- | --- |
| T12 | Signature | **Source correction and retirement.** Record reason and date, preserve history, and remove retired support from search, centroids, and baselines immediately. Verify a corrected source can be retrieved with its own citation. |
| T13 | Signature | **Nightly Python dream runner.** Read stored vectors, record each run, and publish completed results atomically. Test interruption and retirement during a run. |
| T14 | Signature | **Duplicate merges and lineage.** Preserve original notes and citations. Run twice to prove idempotence, then retire one contributing source and confirm the independently supported original is searchable with its surviving citation. |
| T15 | Signature | **Contradictions.** Flag incompatible claims in the same situation, retain both notes, and surface the open flag when either is returned. Verify human resolution persists across reruns. |
| T16 | Signature | **Named brains.** Cluster with HDBSCAN, label through the TypeScript provider interface, and compute centroids. Test two distinct topics, stable brain IDs, and a sparse library whose notes remain searchable in `Inbox`. |
| T17 | Signature | **3D coordinates.** Generate UMAP coordinates with a deterministic fallback for tiny sets. Verify every visible note has finite coordinates from the published run. |
| T18 | Signature | **Private dashboard ingest.** Show where transcript text, notes, and query logs go before import. Verify a local user can read the disclosure, import a file, and inspect its citations. |
| T19 | Signature | **Dashboard search and proof.** Display ranked notes, routing reasons, citations, and both token comparisons. Compare one dashboard response with the MCP response for the same task. |
| T20 | Signature | **Interactive 3D map.** Support rotation, zoom, brain selection, and note inspection. Verify a changed assignment appears after a dream run. |
| T21 | Signature | **Human review controls.** Expose retirement, merge history, and contradiction resolution in the private dashboard. Verify the user can trace a retired source and inspect both sides of a disagreement. |
| T22 | Signature | **Public judge demo on Vercel + Neon.** Deploy the dashboard against a **separate Neon project seeded exclusively from version-controlled synthetic fixtures**. Give the deployment only demo credentials and expose search and inspection. Offer preset judge queries embedded in advance by the pinned TypeScript model, then run retrieval and proof calculations against the demo database on each request. From a signed-out browser, verify the public URL, citation, both baselines, and map. Check every displayed source ID against the synthetic seed manifest. Start deployment as soon as T19 lands and verify the map after T20. |

**December 21 cut line.** T12–T22 are the Signature release. Protect the public link and its data isolation. They are part of the milestone.

## Stretch · First cuts if the schedule slips

| ID | Milestone | One-PR task and acceptance check |
| --- | --- | --- |
| T23 | Stretch | **HNSW optimization.** Benchmark indexed search against exact search on larger fixtures. Enable it where latency improves and filtered recall holds. |
| T24 | Stretch | **Full local-only verification.** After model setup, run ingest, retrieval, and dreaming with Ollama and self-hosted pgvector while external networking is blocked. Confirm all three complete. |

**Drop T23 first, then defer T24.** Exact search already delivers Core, and T03 and T05 still check storage portability and provider controls. If Signature itself slips, defer **T18’s private upload UI** first because MCP already supports ingest, then narrow **T21** to basic review controls. Keep retirement correctness, merge provenance, contradiction flags, the 3D map, and the isolated judge demo.
