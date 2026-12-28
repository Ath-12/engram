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

## Preview experimental grouping

The candidate missed the outlier requirement. `pnpm dream` still uses the
submitted algorithm. To see what **only the experimental grouping** would
change, run `pnpm dream:preview` from the root with the pooled app
`DATABASE_URL` already in the process environment. It does not load an
environment file. The command prints six space-separated integers in this order.

| Position | Count |
| --- | --- |
| 1 | Searchable notes using the configured MiniLM revision |
| 2 | Nonempty brains after grouping, excluding Inbox |
| 3 | Inbox before |
| 4 | Inbox after |
| 5 | Largest non-Inbox brain after grouping |
| 6 | Notes whose brain ID would change, including moves into or out of Inbox |

The [worker](dream/preview.py) takes one read-only, repeatable-read snapshot
under the search role and closes it before grouping. It reads IDs, flags
and stored vectors. It counts each published merge once and uses its originals
for ID matching. Manual brains keep their members and count toward the totals.
It skips new merges, naming, layout, run records and publication. No model or
provider runs. A missing connection or worker failure returns a nonzero exit
code with no diagnostic text. The command has no apply mode.

## Synthetic grouping check

The [submitted benchmark](https://github.com/Ath-12/engram/blob/contest-submission/workers/dream/README.md#synthetic-grouping-check)
repeated subject names in every note. Its low noise count did not predict
what would happen on overlapping subjects.

### Reproduction before testing changes

The submitted worker selects dense regions from a hierarchy of distances
between normalized vectors. Its HDBSCAN settings require five notes per
group and three samples for density estimation. Selecting a broad parent
can absorb most of the library. Selecting its smaller descendants can
exclude many notes between them. The worker drops all negative labels
from the groups, so those notes stay in Inbox. KMeans only splits groups
already selected, aiming for 40 members per part without enforcing a cap.

On the frozen tuning library, two raw groups held 3,882 and 5 notes.
The submitted split left 113 in Inbox and one brain of 108. Removing only
the five notes in the small group changed the raw count to 123 groups and
left 1,090 in Inbox. The candidate left 243 on that reduced set.

A separate stress sequence starts with 400 tuning notes and then mixes
independently sampled subject phrases. It has no accuracy labels. The
first 3,800 notes and the first 3,900 differ by just 100 additions.

| Notes | Raw groups | Largest raw | Largest submitted | Submitted Inbox |
| ---: | ---: | ---: | ---: | ---: |
| 3,646 | 95 | 47 | 47 | 2,701 |
| 3,800 | 2 | 3,142 | 92 | 653 |
| 3,900 | 103 | 77 | 77 | 2,867 |
| 4,000 | 98 | 79 | 79 | 3,001 |

The candidate left 718 in Inbox on the last row. The swing demonstrates
a mechanism on synthetic vectors. The cause and achievable improvement
in a private library remain unverified.

### Frozen experiment

[TypeScript](../../scripts/dream-quality.mts) embeds two disjoint libraries
with the pinned local quantized MiniLM model, revision
`751bff37182d3f1213fa05d7196b954e230abad9`. Each starts at 4,000 unique
texts across 24 uneven topics (41–276 notes per topic) and 200 unrelated
pairs of words. Each adds 190 topical notes and ten outliers. Subjects such
as camera lenses and telescope lenses share vocabulary. The splits use
different topic banks and sentence patterns, with shared contexts and
outlier vocabulary. Templates and repeated phrases still make these notes
simpler than a real library. The [scorer](measure_grouping.py) checks file
SHA-256 hashes before reading vectors. Exact vector bytes can vary by runtime.

The [candidate](dream/grouping.py) looks inside oversized groups once,
keeps cohesive cores and reuses supported previous groups. A note must
meet a per-brain cosine floor (at least 0.60) and beat the runner-up by
0.03 to join an existing group. The recovery pass requires three nearby
neighbors and combines remaining groups by average cosine distance.
It cuts the resulting tree at distance 0.55 and 100 members, then tries
attachment again. Manual brains are outside the experiment.

| Tuning method | Inbox | Correct / placed | Outliers in Inbox | Largest | Same ID after growth |
| --- | ---: | ---: | ---: | ---: | ---: |
| Submitted | 113 | 3,665 / 3,887 | 109 | 108 | 2,917 |
| Cores and nearest only | 614 | 3,328 / 3,386 | 189 | 88 | 3,810 |
| With recovery | 249 | 3,673 / 3,751 | 174 | 88 | 3,969 |

### One holdout run on 28 December 2026

A brain scores its most frequent labeled topic. Ties receive no credit.
Placed outliers always count as errors. For the original cohort we use
the same 3,496 note IDs, including any sent back to Inbox. Growth compares
actual brain IDs after overlap matching, with unchanged Inbox counted
in the all-note measure. Time covers grouping and ID matching on stored
vectors, excluding embedding, storage, merging, naming and layout.

| Holdout measure | Submitted | Candidate | Requirement |
| --- | ---: | ---: | ---: |
| Inbox | 504 (12.6%) | 204 (5.1%) | ≤15% |
| Correct / placed | 3,446 / 3,496 (98.57%) | 3,748 / 3,796 (98.74%) | ≥90% |
| Correct on original cohort | 3,446 | 3,462 | ≥3,446 |
| Outliers in Inbox | 179 / 200 | **159 / 200 (79.5%)** | **≥160** |
| Brains | 106 | 150 | — |
| Largest before / after growth | 92 / 97 | 92 / 92 | ≤100 |
| Same ID after growth | 3,108 / 4,000 | 3,991 / 4,000 | ≥90% |
| Previously grouped retaining ID | 2,631 / 3,496 | 3,796 / 3,796 | ≥90% |
| Grouping time | 1.003 s | 1.061 s | <60 s |

**Decision** — Keep the submitted method. The candidate placed 41 outliers,
one over the limit. No parameters changed after the single holdout run.
The measured grouping code is isolated from production. The evaluator's
candidate import now points at the preview module.

To reproduce tuning from the repository root, use the E: cache settings
in AGENTS.md and a populated `MODEL_CACHE_DIR`. The generator blocks downloads.
It writes only synthetic data under `.cache/grouping`.

```powershell
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
node --experimental-transform-types scripts/dream-quality.mts
workers/dream/.venv/Scripts/python.exe workers/dream/measure_grouping.py tune
```

The recorded one-time evaluation used the same scorer with `holdout`
instead of `tune`. Reserve a new, unseen library for future selection.
