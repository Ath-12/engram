# Run one dream cycle

After applying the [current schema and any dream upgrades](../../db/README.md#current-schema), install the worker dependencies using [AGENTS.md](../../AGENTS.md#commands-update-this-section-as-the-project-grows). From the checkout root run:

```powershell
pnpm dream
```

Node 22 launches CPython 3.13.6 in this directory's `.venv`. Use the pooled
`DATABASE_URL` for the restricted app login. The command reads the configured
database and writes run history. Schedule the command locally if desired.
No scheduler is installed by this project.

Apply migrations through [`0018`](../../db/README.md#current-schema) before using this worker.
Check `LLM_PROVIDERS` before running the worker on private notes. A claim check sends the text of two original
notes and their source labels to the configured provider via TypeScript. By default, labels include imported file names and manual note labels. Set `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS=1` to send neutral labels such as `Source 1` and `Source 2` within each pair. Claim text still goes to the provider. Use a local-only provider configuration if the text must stay on this machine.

## Named brains

The worker checks original pairs within their current brain, then clusters one
stored vector per canonical note. A merged note uses the representative's vector.
Its originals move with it so that retirement can restore surviving evidence in
the same brain. Pairs brought together by clustering can be checked next run.
Independently assigned brains keep their members.

[Clustering](dream/clustering.py) uses scikit-learn HDBSCAN on UUID-sorted,
normalized vectors with exact Euclidean distances. The provisional settings
are five notes per cluster and three samples for density estimation. Fewer
than ten canonical notes, no distinct groups, or noise leave the affected
notes searchable in `Inbox`. No target number of clusters is imposed.

Each cluster competes for one previous automatic brain ID. Jaccard overlap
divides the number of shared original IDs by the size of their union. Matches
start at a provisional 50%, highest first. A second pass matches remaining
overlaps by the share of each previous brain's originals that went to the new
cluster. Both passes break ties by previous brain UUID and sorted original IDs.
This allows a child of a split or a combination of previous brains to retain
one previous ID even if no overlap reaches 50%. Remaining unmatched groups get a deterministic UUID.
An automatic brain with no searchable notes is omitted from lists before
pagination. It remains available by ID. Inbox and manual brains stay listed.

The TypeScript provider receives up to five excerpts nearest the center,
each capped at 400 characters after redacting known source labels, source UUIDs,
filenames, and import-relative paths in both privacy modes. The worker also
redacts recognizable file paths in note text, including for older imports.
Known identifiers are checked again in provider responses and cached names.
Text can still contain other identifying details. Successful names
are cached by brain, prompt version, excerpts, embedding configuration and
privacy mode. Duplicate names receive numeric suffixes. The shared 120-attempt
budget includes retries and fallback. Before checking pairs the worker previews clusters
of the original Inbox and automatic notes. Each nonempty group with a new ID
or a temporary Brain or Topic name reserves one attempt, with a floor of 24
and a ceiling of 90. For 65 unnamed groups that leaves 55 attempts for pairs.
Fewer than ten eligible notes cannot form two groups, so pairs keep all 120.

After merges the worker recomputes groups. New and temporary names take
priority over refreshes. Labels can use unused pair attempts. Retries,
merges and cache hits can change how many groups get names in one run.

On an unsuccessful refresh, a matched group keeps its existing name if
it passes privacy checks. Otherwise it receives a safe temporary name.
Both fallbacks leave the label key empty for a later retry. The CLI's
`deferred` count covers pairs only.
A fully processed unchanged rerun makes zero provider attempts.

## Map coordinates

The worker lays out one stored vector per canonical note, including notes in
Inbox and independently assigned brains. It runs UMAP in UUID order with a
fixed seed and one numerical thread. With fewer than five distinct vectors or
a non-finite UMAP result, it places the notes on a deterministic circle. An
unanchored singleton starts at the origin. An empty library has no points.

The worker reuses exact positions when the canonical IDs and vectors match the
previous publication. When inputs change, it rotates and translates the new
layout to match the surviving points, using translation alone for sparse
anchors. Every surviving point with an unchanged stored vector keeps its exact
coordinates, even when a merge changes the representative of another point.
The layout calculation makes zero provider calls. A fully processed unchanged
dream rerun also makes zero provider calls. If an earlier run deferred claim
checks, a rerun may retry them even when the coordinates stay the same.

The coordinates commit with the rest of the dream snapshot. Dashboard code can
read `engram.current_note_layout` in a transaction using `engram_search`. The
view returns the run, note, and brain IDs and XYZ coordinates. Retired notes
and withdrawn merge results disappear immediately. A restored original
inherits its merge's last point until the next publication. Fresh imports
appear after their first dream publication.

## Pair budget and contradictions

The worker scores stored original vectors within each brain. It considers
pairs from highest cosine similarity to lowest, breaking ties by ordered
note IDs. The contradiction cutoff is provisional at 0.75. Both
`CONTRADICTION_COSINE_THRESHOLD` and `NEW_PAIR_BUDGET` live in
`dream/contradictions.py`. Up to 40 uncached pairs are checked per run.
Each pair may need multiple provider requests for confirmation, grounding
or retries. The bridge permits 120 outbound attempts per run across the first two eligible configured providers. The summary reports `attempts`. Cached pairs stay usable after the budget is spent.

The summary's `deferred` count covers eligible pairs left unchecked, interrupted by the attempt limit or a provider outage, or given invalid output. They
cannot create flags or merges. No rejection is stored for them. Run
`pnpm dream` again to continue. A successful run publishes the completed decisions even if the attempt budget runs out. It caches those decisions by
policy version, ordered note IDs and the digest of note text and source
metadata. Neutral labels use a separate cache key. Policy 6 rechecks older decisions within that budget.

A contradiction requires two incompatible verdicts on the same named
entity under matching conditions and qualifications. Each reply must
quote the exact subject and its full claim sentence, then list every applicable condition, scope restriction and qualifier verbatim. The two qualifier sets must match after normalization. Empty lists are valid only for claims without stated qualifiers. Both claims remain searchable.
Use `search_memory` to inspect the inline opposing claim, citations and
rationale. The existing proof includes that content.

From the repository root, use the pooled app connection for review.

```powershell
pnpm contradictions:list
pnpm contradictions:resolve --flag-id <id> --reason "<text>"
```

The list shows flag IDs, abbreviated note IDs and source counts. Resolution
stores the reason without printing it. Future runs preserve the decision.
The dashboard review controls are tracked separately in T21.

## Duplicate checks

The worker compares eligible original notes in the same brain using exact
cosine similarity of stored vectors. The provisional cutoff of 0.90 in
`dream/merges.py` has only been tested on synthetic data. Each merge candidate
requires two equivalent verdicts with the same grounded subject and scope,
including across notes from the same source. Each reply quotes the subject and its full claim
sentence and lists every qualifying phrase. The worker checks the subject's role
in the claim and checks explicit scope against the original notes. Ambiguous
subjects or scope keep the originals separate.
Grounded paraphrases are eligible for merging. A group can
grow only when every new pair meets both checks. Unchanged cached decisions need no repeat checks. An invalid response after retries and fallback defers only that pair or assigns a temporary brain name without caching it. Other provider failures stop further requests for the run. If a provider request has already succeeded, completed decisions and available names are published, and deferred pairs and unnamed brains can be retried later. If no provider request succeeded, the run fails and preserves the previous publication.

The lowest original UUID supplies the exact wording and stored vector.
Publication copies each distinct citation once, preserves the original
rows and reuses the same result ID for the same set of original IDs.
Retiring a contributing source withdraws the group immediately. Each
original with complete, active support becomes searchable again.

The summary counts original notes read and staged, then the resulting
searchable notes published. Two duplicates can therefore produce
`read 2 | staged 2 | published 1 | deferred 0 | attempts 0`.
Exit code 0 indicates success, 2 a stale snapshot and 1 a failure. A stale run
can be retried as a new invocation. A failure before the database accepts a
start record can only report a fixed diagnostic. Failed runs and early provider stops append a fixed reason to the summary, such as `reason provider_failed` or `reason attempt_budget_exhausted`.

## Publication and recovery

Each transaction switches to `engram_dream` locally. Start commits the run's
input revision and previous publication ID. The worker reads the pinned model's
active vectors and original texts, validates the vectors, then stages
original IDs, observed brains, previous groups, proposed representatives and
destination brains in `dream_staged_inputs`. No transaction stays open during provider calls.

Publication locks the singleton library state row. It checks the revision,
previous publication and exact live membership set. Names, assignments,
merge lineage, flags, caches, the pointer and run metadata commit together.
`dream_brains` stores the published name and normalized mean of the final
canonical vectors per nonempty brain. A zero mean has no usable centroid.
Live search computes means over eligible vectors, so retirement and new
imports take effect immediately. A failed or stale run leaves the pointer alone.
The current view immediately filters newly retired support, even when the
published snapshot predates retirement. Read `engram.current_dream_memberships`
for visible results. Raw `dream_memberships` rows retain the successful
snapshot, including any subsequently withdrawn result IDs.

Ordinary errors and Ctrl+C trigger separate failure recording. A hard kill
or database outage can leave a running record. Runs expire one hour after
start. An expired run cannot publish, and the next invocation marks abandoned
expired runs failed. No automatic deletion occurs.

## Provider bridge

The parent and child exchange one UTF-8 JSON object per line over private
stdio pipes. The first parent frame carries the app URL and the pinned
`embeddingModel` metadata. Python receives neither provider settings nor the
migration URL. Keep stdout exclusively for protocol messages.

The worker calls `dream.bridge.generate(operation, prompt)`. Each request
waits for its reply before another request starts. For example:

```json
{"type":"generate","operation":"label","prompt":"Suggest a short name for these synthetic examples."}
{"value":{"label":"Outreach"}}
```

`claim_check` returns a `verdict` of `equivalent`, `incompatible` or
`unrelated`. TypeScript validates the reply inside the core provider's
`generate` call so its retry and fallback policy applies. A bridge error
returns `{"error":"invalid_output"}` when the chain ends on invalid output, or `{"error":"provider_failed"}` for other provider failures. Claim prompts carry `same_sources` and two claims
with text and source labels. Equivalent and incompatible replies include `left`,
`right`, `left_claim`, `right_claim`, and the arrays `left_qualifiers` and
`right_qualifiers`. Incompatible replies also include
a short `rationale`. Both operations use temperature zero. The final child frame has type `summary`
with `id`, `status`, `read`, `staged`, `published` and `deferred`. The launcher validates
those fields and suppresses raw exceptions and child stderr.

## Verification

`pnpm test` runs the worker unit tests. `pnpm test:storage` runs the storage
pytest suite with a fresh loopback Postgres fixture, synthetic vectors and
an in-process fake provider. The test parent handles fixture-only requests
for ingest and retirement using the actual TypeScript operations. The tests
never need a hosted database, a model download or provider credentials.

## Synthetic grouping check

From the repository root with the pinned model in `MODEL_CACHE_DIR`, run

```powershell
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
node --experimental-transform-types scripts/dream-quality.mts | workers/dream/.venv/Scripts/python.exe workers/dream/measure_grouping.py
```

TypeScript embeds templated notes about 2, 10 or 14 subjects locally. Python
clusters the vectors, then adds 5% more notes and matches IDs by overlap.
The comparison excludes merges, label generation and persistence.

| Notes | Groups | Largest | Inbox | Outside majority topic | Prior grouped notes retaining ID |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | 2 | 10 | 0 | 0 | — |
| 21 | 2 | 11 | 0 | 0 | 20/20 |
| 200 | 10 | 20 | 0 | 0 | — |
| 210 | 11 | 21 | 4 | 0 | 188/200 |
| 3,500 | 209 | 50 | 119 | 0 | — |
| 3,675 | 213 | 53 | 118 | 0 | 3,346/3,381 |

These results use the unchanged grouping algorithm from e1816c7. Repeated
subject names make separation easier. A single broad subject can split into
many groups and the test does not establish how useful those subgroups are.
