# Run one dream cycle

After applying the [current schema and any dream upgrades](../../db/README.md#current-schema), install the worker dependencies using [AGENTS.md](../../AGENTS.md#commands-update-this-section-as-the-project-grows). From the checkout root run:

```powershell
pnpm dream
```

Node 22 launches CPython 3.13.6 in this directory's `.venv`. Use the pooled
`DATABASE_URL` for the restricted app login. The command reads the configured
database and writes run history. Schedule the command locally if desired.
No scheduler is installed by this project.

Apply migrations through [`0015`](../../db/README.md#upgrade-from-0014-to-0015) before using this worker.
Check `LLM_PROVIDERS` before running the worker on private notes. A claim check sends the text of two original
notes and their source labels to the configured provider via TypeScript. By default, labels include imported file names and manual note labels. Set `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS=1` to send neutral labels such as `Source 1` and `Source 2` within each pair. Claim text still goes to the provider. Use a local-only provider configuration if the text must stay on this machine.

## Pair budget and contradictions

The worker scores stored original vectors within each brain. It considers
pairs from highest cosine similarity to lowest, breaking ties by ordered
note IDs. The contradiction cutoff is provisional at 0.75. Both
`CONTRADICTION_COSINE_THRESHOLD` and `NEW_PAIR_BUDGET` live in
`dream/contradictions.py`. Up to 40 uncached pairs are checked per run.
Each pair may need multiple provider requests for confirmation, grounding
or retries. The bridge permits 120 outbound attempts per run across the first two eligible configured providers. The summary reports `attempts`. Cached pairs stay usable after the budget is spent.

The summary's `deferred` count covers eligible pairs left unchecked or interrupted by the attempt limit. They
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
grow only when every new pair meets both checks. Unchanged cached decisions need no repeat checks. A provider failure after retries
and fallback fails the run and preserves the previous publication.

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
start record can only report a fixed diagnostic.

## Publication and recovery

Each transaction switches to `engram_dream` locally. Start commits the run's
input revision and previous publication ID. The worker reads the pinned model's
active vectors and original texts, validates the vectors, then stages
original IDs, brains, previous groups and proposed representatives in
`dream_staged_inputs`. No transaction stays open during provider calls.

Publication locks the singleton library state row. It checks the revision,
previous publication and exact live membership set. The pointer and successful
run metadata commit together. A failed or stale run leaves the pointer alone.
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
returns `{"error":"provider_failed"}`. Claim prompts carry `same_sources` and two claims
with text and source labels. Equivalent and incompatible replies include `left`,
`right`, `left_claim`, `right_claim`, and the arrays `left_qualifiers` and
`right_qualifiers`. Incompatible replies also include
a short `rationale`. Claim requests use temperature zero. The final child frame has type `summary`
with `id`, `status`, `read`, `staged`, `published` and `deferred`. The launcher validates
those fields and suppresses raw exceptions and child stderr.

## Verification

`pnpm test` runs the worker unit tests. `pnpm test:storage` runs the storage
pytest suite with a fresh loopback Postgres fixture, synthetic vectors and
an in-process fake provider. The test parent handles fixture-only requests
for ingest and retirement using the actual TypeScript operations. The tests
never need a hosted database, a model download or provider credentials.
