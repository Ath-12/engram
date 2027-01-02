# ADR 0002 · Data model and lifecycle

- Status: Accepted
- Date: 2026-12-05

## Decision

Use a relational schema for one private library with pgvector for embeddings and centroids. Make schema and role changes through `db/migrations`. Use `DATABASE_URL` for least-privilege runtime access and reserve the direct `DATABASE_URL_DIRECT` owner connection for migrations. Grant each runtime the operations it needs. Preserve source and note records through retirement, merges, and nightly runs. [Architecture](../ARCHITECTURE.md) · [Project rules](../../AGENTS.md#tech-rules)

Bootstrap provisions the restricted login and a `NOLOGIN` retrieval role. The login can switch to the retrieval role without inheriting or administering it. Search uses `SET LOCAL ROLE` for its transaction. Migration grants let that role read the search tables and insert retrieval history.

## Tables and constraints

| Table | Main fields and invariants |
| --- | --- |
| `sources` | ID, stable source key, safe display label, content hash, ingest state, original token count, tokenizer, optional predecessor ID, creation time. Unique source key and content hash identify a version. Original files remain in the user's storage. |
| `chunks` | ID, source ID, ordinal, source offsets, optional heading and timestamp range, token count, fingerprint, processing state, and successful distillation provider/model. Unique `(source_id, ordinal)`. Store passage metadata and checkpoints. Read original text locally when retrying. |
| `memory_notes` | ID, immutable text, creation method (distilled, manual, or merged), optional prompt/model revision, and creation time. Manual entries have their own source and chunk. |
| `note_provenance` | Note ID, source ID, chunk ID, and supporting passage span. A composite foreign key ensures the chunk belongs to the cited source. Unique note, chunk, and span prevent duplicate citations. |
| `embeddings` | Note ID, pinned model/revision and pooling configuration, and normalized `vector(384)`. Enforce one active vector per note for the selected configuration. A new configuration needs a backfill and a coordinated cutover of note vectors, query vectors, and centroids. |
| `brains` | Stable ID, name, summary, normalized mean `vector(384)` centroid, and publication run. `Inbox` holds new and unclustered notes. Exclude empty centroids from automatic routing. |
| `note_brain_memberships`, `note_layout` | Version membership and XYZ coordinates by publication. Enforce at most one current brain per searchable note. Coordinates are keyed by note and run. |
| `dream_runs` | ID, input version, status, start and completion times, and publication time. |
| `merges`, `merge_inputs` | Merge ID, resulting note ID, producing run, unique fingerprint of the sorted inputs and embedding configuration, and links to each original. The result uses one original's wording and vector and cites all inputs. Original records remain inspectable. |
| `contradictions` | ID, ordered pair of distinct note IDs, rationale, `open` or `resolved` status, detection run, and resolution details. Unique ordered pair. Keep both claims and their references. |
| `source_retirements` | Unique source version ID, required reason, and retirement time. A corrected file is a new source version with its own provenance. |
| `retrieval_logs`, `retrieval_log_items` | Log time, brain ID and name at search time, query-free route mode and reason, tokenizer, returned-token count, and both baseline values. Child rows store the returned note ID, rank, raw cosine similarity, and rerank score. Persist the log and its items together. Store no query text or task embedding in the history. |

## Lifecycle and consistency

- **Publish ingestion.** Persist a completed chunk's validated notes, citations, embeddings, and checkpoint together. Retry by source version and chunk ordinal. Publish completed sources and add their notes to `Inbox` atomically. Partial imports stay out of search.
- **Publish dreaming.** Stage a run against a library revision. Commit memberships, centroids, layout, merges, and flags together after checking the input revision. Ingest publication and retirement advance that revision, so an in-flight run cannot overwrite newer eligibility. Keep the last successful assignments when a run fails. Once flagged, a contradiction resolution survives a rerun of the same pair.
- **Retire sources.** Exclude notes that depend on a retired source immediately. Withdraw any affected merged note. Restore original notes whose own active sources independently support them and return only their surviving citations. Keep merge and retirement history. Compute routing centroids and baseline inputs from the resulting searchable set. History remains available for explicit inspection.
- **Read retrieval consistently.** Use one database snapshot for brain selection, ranking, citations, contradiction state, and baseline inputs. Count distinct source IDs over the relevant eligible set. Retain the calculated values in the log even after memberships or source eligibility change. [Retrieval and token proof](../ARCHITECTURE.md#retrieval-and-token-proof)

### T13 publication boundary · 2026-12-12

Use the pooled app login with a transaction-local `engram_dream` role.
Share source eligibility through `note_refs_with_state` and
`eligible_note_vectors` so retrieval and maintenance agree on retired,
partial and mixed support. Both use the pinned embedding configuration.

For T13, stage a versioned snapshot of existing note and brain IDs in
`dream_memberships`. Leave live assignments unchanged. Lock the singleton
library state at publication and check the input revision, the prior run ID
and the exact eligible membership set. The prior run ID distinguishes two
runs that read the same library revision. Commit the successful run metadata
and current pointer together. Filter the current view by live eligibility
while retaining historical snapshots. Later stages extend this transaction
to cover their results. [Run lifecycle](../../workers/dream/README.md)

### T14 duplicate publication · 2026-12-12

Compare stored original vectors within one brain. Require provider confirmation
for every new pair, including every pair across two groups being combined.
Use the lowest original UUID as representative. The SHA-256 fingerprint of a
JSON array containing the sorted original UUID array, embedding model ID,
revision, and pooling identifies a reusable result. An extension creates a
new flat group and preserves the previous result. Search follows a superseded
result to a current group that contains its complete original input set.

Stage the complete original input set in `dream_staged_inputs`. Check its
IDs, assignments and prior groups under the T13 publication lock. In the same
transaction, copy the representative text and vector, union provenance,
insert a live result membership in the shared brain and publish the canonical
`dream_memberships` rows. Keep original live assignments and all lineage.

Only results in the current publication with fully supported inputs suppress
originals in `eligible_note_vectors`. A retirement or correction withdraws the
result at commit. The current snapshot expands a withdrawn result to its
independently eligible originals. The all-citations rule still excludes an
original with mixed support. New imports are searchable immediately without
appearing in an earlier snapshot.

### T15 contradiction publication

Classify same-brain original pairs in descending stored cosine similarity,
then ascending ordered note IDs. The cache key combines the pair IDs, claim-policy
version, and a digest of both texts and their source IDs and labels. Policy 4
checks the quoted conditions against the notes. Spend the run budget only
on cache misses. Deferred pairs have no decision and cannot authorize a
merge or a flag. Publish new decisions and incompatible pairs in the same
transaction as the T14 snapshot. Record the deferred count on the run.

Keep the flag on the ordered originals. Map both ends through current
and superseded merge lineage for retrieval and review. Show one flag per
distinct visible pair, preferring an existing human resolution and then
the earliest detection. When support disappears, hide the flag without
changing its history. If both sides become eligible again, the same
open flag can return. An independently supported original retains its own
pair history if a merge is withdrawn. Within the selected brain, include
the opposing claim, active citations and rationale in the existing token
projection. An eligible opponent outside the selected brain contributes
only the flag ID, as specified by [ADR 0003](0003-mcp-contract.md).

A human resolution records a nonblank reason and database time once.
Publication never replaces an existing pair or reopens a resolved flag.
[Storage and role setup](../../db/README.md#current-schema)

### Main brains · 2027-01-02

`brains` stays the dream's own layer for finding duplicates. Main brains are a
separate layer that the person owns:

| Table or view | Main fields and invariants |
| --- | --- |
| `main_brains` | ID, name, description, position and removal time. Active names are unique without regard to capitals. Removal keeps the row. |
| `main_brain_choices` | Note ID, main brain ID (empty means Unsorted on purpose), who chose (`hand`, `file` or `agent`) and the run of a file. Rows are only added. |
| `main_brain_runs` | One applied sorting file and when it was undone. |
| `note_main_brains` (view) | The choice that counts for each note. |

- **The newest choice counts**, unless its run was undone. Undo therefore brings back whatever was there before. `sort` leaves a note alone when its choice was made by hand.
- **Choices are stored on original notes.** A merged note gets its main brain from its originals: the newest choice by hand, else the original whose wording is shown, else the newest choice. If the dream later splits them, each has its own choice again.
- **Repair** adds notes without a choice, so they are Unsorted. **A corrected file** is a new source, so its notes are Unsorted too, except that `submit_notes` can choose. **Retirement** hides notes and keeps their choices.
- **The dream role has no access.** Changing main brains does not advance the library revision, so a running dream is not disturbed.

## Indexes

Use B-tree indexes for source versions and ingest status, chunk source/ordinal, provenance in both directions, current membership by brain and note, merge fingerprints and inputs, open contradiction lookups on both note IDs, and retrieval logs by brain and time. Index the required foreign-key lookup paths and use the unique retirement key for eligibility checks.

Start with **exact cosine distance** over eligible notes in the selected brain. For larger collections, benchmark an **HNSW** index using `vector_cosine_ops` on `embeddings`. HNSW supports incremental growth without an index-training phase, with higher memory and build cost. Filtering an approximate scan by brain can underfill the result. Refill with exact search inside the selected brain when needed and compare filtered recall against exact results before enabling HNSW. Exact search remains the portable path for pgvector installations without HNSW. [pgvector HNSW and filtering](https://github.com/pgvector/pgvector#hnsw) · [Stretch backlog](../BACKLOG.md#stretch--first-cuts-if-the-schedule-slips)
