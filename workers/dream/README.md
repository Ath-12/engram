# Run one dream cycle

After [storage setup](../../db/README.md#dream-runner), install the worker dependencies using [AGENTS.md](../../AGENTS.md#commands-update-this-section-as-the-project-grows). From the checkout root run:

```powershell
pnpm dream
```

Node 22 launches CPython 3.13.6 in this directory's `.venv`. Use the pooled
`DATABASE_URL` for the restricted app login. The command reads the configured
database and writes run history. Schedule the command locally if desired.
No scheduler is installed by this project.

Apply migration `0009` before using this worker. Check `LLM_PROVIDERS` before
running it on private notes. A claim check sends the text of two original
notes to the configured provider via TypeScript. Use a local-only provider
configuration if the text must stay on this machine.

## Duplicate checks

The worker compares eligible original notes in the same brain using exact
cosine similarity of stored vectors. The provisional cutoff of 0.90 in
`dream/merges.py` has only been tested on synthetic data. Each candidate
requires an equivalent verdict for scope, conditions and advice. A group can
grow only when every new pair meets both checks. Existing group members
need no repeat checks against one another. A provider failure after retries
and fallback fails the run and preserves the previous publication.

The lowest original UUID supplies the exact wording and stored vector.
Publication copies each distinct citation once, preserves the original
rows and reuses the same result ID for the same set of original IDs.
Retiring a contributing source withdraws the group immediately. Each
original with complete, active support becomes searchable again.

The summary counts original notes read and staged, then the resulting
searchable notes published. Two duplicates can therefore produce
`read 2 | staged 2 | published 1`.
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
returns `{"error":"provider_failed"}`. Claim prompts contain only a JSON
array of two strings. The final child frame has type `summary`
with `id`, `status`, `read`, `staged` and `published`. The launcher validates
those fields and suppresses raw exceptions and child stderr.

## Verification

`pnpm test` runs the worker unit tests. `pnpm test:storage` runs the storage
pytest suite with a fresh loopback Postgres fixture, synthetic vectors and
an in-process fake provider. The test parent handles fixture-only requests
for ingest and retirement using the actual TypeScript operations. The tests
never need a hosted database, a model download or provider credentials.
