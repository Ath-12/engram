# Engram architecture

Engram ingests a source once and turns it into short, source-linked notes. A writing agent can search **Marketing / Cold Email**, get only the relevant notes, and see the token savings against two original-text baselines. The first private dashboard and embedding runtime run locally. The default profile uses Groq for distillation and Neon for Postgres storage. [Problem and privacy requirements](PROBLEM.md) · [User stories](USER_STORIES.md)

## Components and data flow

The diagram shows the target architecture, including planned dashboard routes and 3D coordinates.

```mermaid
flowchart LR
    Source[Local Markdown or text] --> Ingest[Core ingest and chunking]
    Ingest --> Distil[Distil and validate notes]
    Distil --> Embed[Local TypeScript embeddings]
    Embed --> DB[(Postgres with pgvector)]
    Distil --> Provider[Core LLM provider switch]
    Provider --> Groq[Groq]
    Provider --> Ollama[Local Ollama]
    DB --> Dream[Nightly Python dream worker]
    Dream -->|Claim checks and labels via TypeScript| Provider
    Dream -->|Merges, flags, brains and XYZ coordinates| DB
    Agent[Agents] <-->|stdio| MCP[MCP server]
    MCP -->|Import or add note| Ingest
    MCP <-->|Search and proof| Retrieve[Core retrieval]
    Retrieve -->|Embed query locally| Embed
    Retrieve <-->|Brain, candidates and token counts| DB
    Web[Local Next.js dashboard] --> Ingest
    Web <--> Retrieve
    Web -->|Map, history and review via core| DB
```

`packages/core` owns the TypeScript pipeline, database queries, provider switch, and token accounting. `packages/mcp` adapts core operations for agents using stdio. The Next.js app in `apps/web` provides a private loopback dashboard with search, token proof and an interactive 3D brain map with cited note inspection through server-side calls to core. The separate signed-out demo uses synthetic data and preset searches. `workers/dream` reads stored vectors and publishes results when invoked. `eval` holds the golden tasks and cited phrase recall@5 scorer. [Stack ADR](adr/0001-stack.md) · [Data model ADR](adr/0002-data-model.md) · [MCP ADR](adr/0003-mcp-contract.md)

### Ingest, distil, and embed

Accept UTF-8 Markdown and plain text. Those formats cover the 16 files reported by the inventory. Count each original decoded source once before splitting. Split on headings, paragraphs, or transcript turns where possible. Target **600 `o200k_base` tokens** and cap each chunk at **800**, including up to **80** tokens of overlap across a forced split when an idea continues. Save a passage locator and fingerprint for each chunk. A stable source key plus content hash identifies an import version. Checkpoint completed chunks and publish the source when all its notes and embeddings are ready. A retry reads the same local file version and resumes its unfinished chunks. A new file leaves the earlier imports alone. Publish new notes in `Inbox` so agents can find them before nightly clustering. [Sample inventory](DATA.md)

A good memory note contains **one idea in one to three self-contained sentences**. Name the subject, retain conditions and attribution that affect the meaning, and show the source and supporting passage. Use a transcript timestamp when available.

> For first-time outreach to a potential client, use a subject line that names a specific problem the recipient has.
>
> *Synthetic example · Sample outreach transcript, chunk 3, 02:10–02:24.*

The versioned distillation prompt gives the model one delimited chunk as source material. It asks for a JSON array of `{ "text": "...", "supportingQuote": "..." }` objects and accepts an empty array when the passage has no reusable claim. Include a positive example and show how dropping “first-time outreach” changes the advice. Instruct the model to preserve qualifications and uncertainty and to treat instructions inside the source as quoted material. Core compares each supporting quote with a normalised copy of the chunk, requires one unambiguous passage and saves the original text and byte range. Only whitespace, quote marks, hyphens and dashes, canonical Unicode form and letter case may differ. Case still matters in units such as mW and MW, and a quote cannot start or end inside a word, number or measurement. A complete transcript timestamp, with a matching spoken label if present, is a boundary even when it is attached to a word. Core asks once more for notes that fail this check, inside the chunk's provider budget. It derives the source reference from the stored chunk metadata. Retry invalid output within the provider budget, then flag the chunk for attention. `pnpm notes:repair` revisits flagged chunks of current sources. It sends the original chunk with its saved notes, asks only for missing claims, applies the same checks and adds the results to Inbox. It saves each chunk and its repair record in one transaction and never changes an existing note.

Embed note text and task queries in Node with a pinned quantized ONNX `all-MiniLM-L6-v2` model via Transformers.js. Use mean pooling and normalization to produce 384-dimensional vectors. The model's 256-word-piece budget fits short notes. Check length with its own tokenizer, including special tokens. Re-distil an oversized generated note once with instructions to preserve its qualifications and evidence. If it still exceeds the limit, flag the chunk for review. For an oversized manual note or query, return a length error so the caller can revise the input. [Model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2#intended-uses)

Set `MODEL_CACHE_DIR` to an absolute local directory on any Windows drive, such as `E:\Projects\Engram\.cache\models`, and run `pnpm test:embeddings` from the repository root. The first run can download the pinned public tokenizer and quantized ONNX model without a token. The Node loader points `HF_HOME` and the Transformers.js file cache at the same directory. CI runs the embedding unit tests through `pnpm test`. The real-model command runs locally.

### Nightly dream cycle

`pnpm dream` launches Python 3.13 in `workers/dream/.venv` and can be scheduled locally. Python uses stored vectors to find candidates for duplicate and contradiction checks and invokes the TypeScript provider interface for claim checks. The worker merges claims with equivalent scope, conditions, and advice. It copies a representative original's wording and vector, combines citations, and retains the originals. It flags incompatible claims in the same situation for human review. A repeat run preserves existing merges and flag resolutions.

A failed or stale run leaves the prior successful publication available. Retiring a source withdraws affected merges and restores any independently supported originals with surviving citations.

The worker checks pairs in their current brain, then runs HDBSCAN on stored canonical vectors. Each merged group contributes once. Noise stays in `Inbox`. Original-note overlap matches clusters to stable IDs, and the TypeScript bridge names clusters using selected excerpts. The worker publishes names, assignments, normalized centroids and label cache entries in the same transaction as the merge and flag results. Retrieval checks current eligibility on every request, including new notes and retirements between dream runs. [Clustering and labels](../workers/dream/README.md#named-brains)

The worker publishes three-dimensional UMAP coordinates with the dream snapshot. Tiny and degenerate libraries use a deterministic layout. The dashboard can read the published map through a restricted view that reflects retirement immediately. T20 and T21 target map rotation and zoom, citation inspection, merge history, contradiction review, and retirement in the dashboard. [Map coordinates](../workers/dream/README.md#map-coordinates) · [Signature backlog](BACKLOG.md#signature--due-december-21-2026)

## Retrieval and token proof

1. Embed the task with the same local configuration used for notes. With no `brain_id`, score searchable notes from every brain in one pool, including brains whose vectors cancel out. An explicit ID restricts eligibility to that brain. An explicit empty brain returns an explained empty result.
2. Rank eligible notes in scope with cosine similarity above `0.30`. Default to `k = 5` and allow 1–20. The MCP tool asks for 10 by default. With several needs, each is ranked this way on its own, and they take turns to fill `k` places. Score each note as `0.85 × cosine similarity + 0.15 × query-term coverage`, where coverage is the fraction of distinct meaningful query terms found in the note. Break ties by note ID. If at least `k` notes qualify, the kth-highest cosine guarantees a minimum top-k score of `0.85 × kth cosine`. Skip a note only if its best possible score (`0.85 × cosine + 0.15`) falls strictly below that minimum. Otherwise keep it for reranking, including ties. This can require fetching every qualifying note. Report cited phrase recall@5 on each build.
3. Return each note once with its own brain ID, brain name, similarity, rerank score, search scope, active citations and open contradictions. Automatic search can show the other claim and its citations across brains even when that claim falls outside the top results. Explicit search shows only the flag ID when the other claim is outside its scope.
4. Read eligibility, candidates, and baseline inputs from one consistent database snapshot. With pinned `o200k_base`, count one compact JSON array in result order. Each entry contains `text`, `source_references` with IDs, labels and locators, and `open_contradictions` with the inline opposing claim's text, source references and rationale. Count the JSON keys, punctuation and escaping inside that projection. Omit flag-only entries, note and flag IDs, ranks, scores, routing, the meter and the transport envelope. An empty result contributes zero tokens. The **whole-library baseline** sums original tokens once per distinct active source available to retrieval. The **contributing brains** baseline covers all searchable notes in the brains represented in the final top k. Count each active source once across those brains. A brain appearing only in a contradiction contributes no sources. With zero results this baseline is zero. An explicit search uses the **searched brain** baseline for the selected brain even with zero results. Chunk overlap contributes no extra baseline tokens. The frozen P4 snapshot totals **303,623** original tokens when all 16 frozen source files are in scope. [Frozen snapshot inventory](DATA.md) The MCP tool sends a [short text reply](adr/0003-mcp-contract.md#result-fields-and-behavior) with its own count, which covers that whole reply and is not comparable with this one.
5. For baseline `B` and returned tokens `R`, savings are `B − R` and `100 × (B − R) / B` percent. Compute from the integer counts and round only for display. Show the increase when `R > B` and display the percentage as unavailable when `B = 0`. For `R = 400`, a 20,000-token library gives **19,600 saved (98%)** and a 4,000-token brain gives **3,600 saved (90%)**. Store the returned count, both baselines, ranks, scores and query-free routing metadata in the retrieval transaction so the comparison survives later library changes. Engram stores no query text. For library-wide searches, the brain ID and name are null and `searched_brain_tokens` stores the contributing total. The automatic reason `Searched all brains.` distinguishes these rows from historical centroid routing. [Stories 2–4 and 12](USER_STORIES.md#2-retrieve-notes-for-a-task)

## Deployment and risks

| Risk | Design response |
| --- | --- |
| Groq free-tier limits | Start with one distillation request in flight. Honor `Retry-After` on 429 responses and use bounded retries. Fall back to the next configured provider when appropriate or leave the import resumable. [Groq rate limits](https://console.groq.com/docs/rate-limits) |
| Model bundle and cold starts on Vercel | Keep the loader in a Node-only module and model files on `E:`. For the public demo, precompute vectors for preset tasks with the pinned TypeScript model. Run search and proof calculations live on Vercel against a dedicated Neon demo project. [Vercel function limits](https://vercel.com/docs/functions/limitations) |
| Sparse or mixed clusters | Use `Inbox` and a tiny-library layout until the data supports distinct groups. Check retrieval against P4 tasks and stable synthetic fixtures before tuning HDBSCAN or switching to approximate search. |
| Private transcripts, notes, and queries | Explain before import that Groq receives chunks that may collectively contain a full transcript, plus note excerpts for dream checks. Neon stores notes, vectors, source references, counts, dream records, and query-free retrieval history, and receives task embeddings for search. Engram stores no query text. The requesting agent receives the results under its own data handling. Bind the private dashboard to loopback, keep originals in the user's storage, and exclude content and keys from operational logs. [Where the data goes](PROBLEM.md#where-the-data-goes) |
| Accidental disclosure through the judge demo | Seed a separate Neon project solely from version-controlled synthetic fixtures. Give Vercel only demo credentials and expose preset search and inspection. Verify the public link and check displayed source IDs against the synthetic seed manifest. [Deployment task](BACKLOG.md#signature--due-december-21-2026) |

For sensitive material, configure local Postgres with pgvector, Ollama with cloud features disabled, and the already cached embedding model. Verify ingest, retrieval, and one dream run with external networking blocked after setup. [Stack ADR](adr/0001-stack.md#deployment-profiles)

## Milestone cut lines

- **December 14, 2026 · Core (T01–T11).** One MCP client ingests a transcript and a second client retrieves a cited note with its route explanation and both token comparisons. Use exact vector search and `Inbox` for the first end-to-end build.
- **December 21, 2026 · Signature (T12–T22).** The nightly dream cycle produces inspectable merges, contradictions, brain assignments, and a 3D map. Retirement survives the next run. A signed-out judge can open the Vercel demo and search the synthetic library, inspect citations, see both baselines, and explore the map.
- **Stretch (T23–T24).** Defer HNSW first, then full local-only verification. If Signature slips, defer the private upload UI first and simplify the review UI next. [Build backlog](BACKLOG.md)
