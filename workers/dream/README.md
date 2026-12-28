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

### Source-aware recovery

The [global pass](dream/grouping.py) uses HDBSCAN and normalized vectors,
retains supported previous groups, and splits oversized groups. The
[source pass](dream/source_groups.py) considers leftovers from files with
at least five unplaced notes. Each note participates once. For multiple
citations the file with the most remaining notes wins, with ties settled
by source ID. An existing brain must win globally by 0.04, reach 0.60 cosine
similarity and contain at least two notes from a shared file.

For new groups, the worker subtracts the library's mean vector to reduce
the influence of common wording. Within a file it repeatedly combines the
closest subgroups by average cosine distance. It cuts the tree at 0.94
distance or 100 notes and checks each note against the other members,
excluding itself. A match below 0.18 on these centered vectors is too weak.
Groups smaller than five fall away. Unplaced notes stay searchable in Inbox.
Source IDs guide membership only. The naming step excludes known source
identifiers and rejects paths and file-like labels.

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
Below ten notes, pairs keep all 120 unless source recovery finds a group.

After merges the worker recomputes groups. New and temporary names take
priority over refreshes. Labels can use unused pair attempts. Retries,
merges and cache hits can change how many groups get names in one run.

On an unsuccessful refresh, a matched group keeps its existing name if
it passes privacy checks. Otherwise it receives a safe temporary name.
Both fallbacks leave the label key empty for a later retry. The CLI's
`deferred` count covers pairs only.
A rerun can use cached labels when the brain ID and naming inputs are unchanged.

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
The layout calculation makes zero provider calls. If an earlier run deferred claim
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

## Preview grouping

With the pooled app `DATABASE_URL` already in your environment, run these
from the repository root. Neither command loads an environment file.

```powershell
pnpm dream:preview
pnpm dream:preview --sample
```

The default command prints six space-separated integers in this order.

| Position | Count |
| --- | --- |
| 1 | Searchable notes using the configured MiniLM revision |
| 2 | Nonempty brains after grouping, excluding Inbox |
| 3 | Inbox before |
| 4 | Inbox after |
| 5 | Largest non-Inbox brain after grouping |
| 6 | Notes whose brain ID would change, including moves into or out of Inbox |

The [worker](dream/preview.py) uses the search role inside one read-only,
repeatable-read transaction. Counts require only IDs, flags and stored vectors.
Existing merges count once with their original citations. Manual brains
stay fixed and count toward the totals. Both modes skip new merges, naming,
layout, run records and publication. No provider or embedding model runs.
A failure prints one fixed reason and exits nonzero.

**Sampling displays private text.** Run it in a private, unrecorded terminal.
It refuses redirected output. Seed 6035 chooses five groups from the new
source pass and five more from the remaining automatic proposals. Each
section shows five randomly chosen excerpts of up to 160 characters.
Only the 50 selected visible IDs are used to fetch text in the same snapshot.
Sampling saves nothing. Terminal scrollback may retain what you see.
The command returns a safe error if there are too few eligible proposals.
Run this before a normal dream. A real dream can produce different counts
because it can merge notes and change which representatives are grouped.

## Source grouping evaluation

Frozen at [0158153](https://github.com/Ath-12/engram/commit/0158153a7217dd625c548cdf90ea0480f1eeb1ed)
before opening the new holdout. The [generator](../../scripts/source-quality.mts)
uses the cached, pinned local MiniLM model. The [scorer](measure_sources.py)
checks hashes of the synthetic vectors and metadata before evaluation.
Each split has 3,645 notes in 520 files. There are 485 small files of 1–5
notes, including 200 unrelated singletons, and 35 lecture-style files of
40–108 notes, including 130 strays. Seven alternate unrelated subjects.
The two libraries use different subject banks, speakers, wording and places.
The previous experiment's holdout stayed closed.

On tuning, the earlier preview left 1,658 notes in Inbox (45.49%).
Of these, 1,429 came from long files. Topical long-file leftovers had
a median nearest-neighbor cosine of 0.60. Global bonus variants penalize
different-source pairs by the indicated distance, equivalent to favoring
same-file matches at a shifted cut. The file-by-file method was simpler
and scored better than either bonus on accuracy.

| Tuning option | Inbox | Correct / placed | Long-file strays left |
| --- | ---: | ---: | ---: |
| Previous preview | 1,658 | 1,774 / 1,987 | 116 |
| 0.10 bonus | 340 | 2,785 / 3,305 | 28 |
| 0.20 bonus | 473 | 2,906 / 3,172 | 99 |
| Within-file recovery | 459 | 2,934 / 3,186 | 101 |

### Single source holdout run

| Measure | Result | Required |
| --- | ---: | ---: |
| Inbox | 420 / 3,645 (11.52%) | ≤15% |
| Correct among placed | 3,137 / 3,225 (97.27%) | ≥90% |
| Unrelated small-file notes left in Inbox | 185 / 200 (92.5%) | ≥80% |
| Long-file strays left in Inbox | 109 / 130 (83.85%) | Report separately |
| Largest automatic brain, including growth runs | 100 | ≤100 |
| Same ID after adding 182 notes | 3,486 / 3,645 (95.64%) | ≥90% |
| Same ID after adding one 88-note file | 3,501 / 3,645 (96.05%) | ≥90% |
| Same input in reverse order | Identical assignments and recovered groups | Identical |
| Grouping and matching, slowest base run | 1.936 s | <60 s |

All gates passed. There were 158 proposed brains, including 48 formed by
source recovery. Each group scores its most common labeled subject. A tie
scores zero. All placed outliers count as errors. Both growth runs start
from the original assignments and count unchanged Inbox as stable. Among
previously grouped notes, 3,110 and 3,112 of 3,225 kept their IDs respectively.
Timing excludes vector generation, provider work, storage and layout.
The templates only approximate lectures. These results do not establish
the accuracy or coverage of a private library.

The repeatability gate gives the method identical prior memberships on both
runs. Publishing changes that input. In a separate tuning-only check, using
the first result as history changed 237 of 3,645 assignments and moved
Inbox from 459 to 405 without adding notes. Two full dreams on a smaller
72-note disposable fixture did retain the same IDs and names. Expect
possible movement on a second dream in a larger library.

For a tuning run, set the E: caches and use a populated `MODEL_CACHE_DIR`.

```powershell
$env:OMP_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
node --experimental-transform-types scripts/source-quality.mts tune
workers/dream/.venv/Scripts/python.exe workers/dream/measure_sources.py tune
```

Both commands took `holdout` for the recorded comparison. Future trials
need a new holdout. Generated data stays under `.cache/sources-eval`.

## Synthetic grouping check

The rest of this section describes the **earlier** experiment at
[6935ac1](https://github.com/Ath-12/engram/commit/6935ac12ffc743766b3418e3aabad086c4511fa4).
Its candidate became the baseline for the source experiment above.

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
