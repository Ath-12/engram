# Run one dream cycle

After [storage setup](../../db/README.md#dream-runner), install the worker dependencies using [AGENTS.md](../../AGENTS.md#commands-update-this-section-as-the-project-grows). From the checkout root run:

```powershell
pnpm dream
```

Node 22 launches CPython 3.13.6 in this directory's `.venv`. Use the pooled
`DATABASE_URL` for the restricted app login. The command reads the configured
database and writes run history. Schedule the command locally if desired.
No scheduler is installed by this project.

T13 reads stored vectors and records the eligible notes and their existing
brain IDs. It leaves live assignments, embeddings and note content untouched.
Later stages implement merging, contradiction checks, clustering and layout.
The snapshot cycle makes zero LLM calls.

The summary contains the run ID, status and counts read, staged and published.
Exit code 0 indicates success, 2 a stale snapshot and 1 a failure. A stale run
can be retried as a new invocation. A failure before the database accepts a
start record can only report a fixed diagnostic.

## Publication and recovery

Each transaction switches to `engram_dream` locally. Start commits the run's
input revision and previous publication ID. The worker reads the pinned model's
active vectors through shared search eligibility, validates them, then stages
a complete set of memberships. No transaction stays open during computation.

Publication locks the singleton library state row. It checks the revision,
previous publication and exact live membership set. The pointer and successful
run metadata commit together. A failed or stale run leaves the pointer alone.
The current view immediately filters newly retired support, even when the
published snapshot predates retirement. Read `engram.current_dream_memberships`
for visible results. Raw run-scoped rows include staging and history.

Ordinary errors and Ctrl+C trigger separate failure recording. A hard kill
or database outage can leave a running record. Runs expire one hour after
start. An expired run cannot publish, and the next invocation marks abandoned
expired runs failed. No automatic deletion occurs.

## Provider bridge

The parent and child exchange one UTF-8 JSON object per line over private
stdio pipes. The first parent frame carries the app URL and the pinned
`embeddingModel` metadata. Python receives neither provider settings nor the
migration URL. Keep stdout exclusively for protocol messages.

Future stages call `dream.bridge.generate(operation, prompt)`. Each request
waits for its reply before another request starts. For example:

```json
{"type":"generate","operation":"label","prompt":"Suggest a short name for these synthetic examples."}
{"value":{"label":"Outreach"}}
```

`claim_check` returns a `verdict` of `equivalent`, `incompatible` or
`unrelated`. TypeScript validates the reply inside the core provider's
`generate` call so its retry and fallback policy applies. A bridge error
returns `{"error":"provider_failed"}`. Future callers should supply only the
excerpts needed for that request. The final child frame has type `summary`
with `id`, `status`, `read`, `staged` and `published`. The launcher validates
those fields and suppresses raw exceptions and child stderr.

## Verification

`pnpm test` runs the worker unit tests. `pnpm test:storage` runs the storage
pytest suite with a fresh loopback Postgres fixture, synthetic vectors and
an in-process fake provider. The test parent handles fixture-only requests
for ingest and retirement using the actual TypeScript operations. The tests
never need a hosted database, a model download or provider credentials.
