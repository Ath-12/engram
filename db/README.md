# Engram storage

T03 stores source versions, chunk checkpoints, notes, citations, and embeddings in the `engram` schema. Original sources stay outside the database. Offsets are zero-based, end-exclusive UTF-8 bytes. Ingest and distillation validate the offsets against the original bytes.

## Disposable test

Run `pnpm test:storage` from the repository root with a Linux Docker engine available. On this Windows machine, first verify **Docker Desktop → Settings → Resources → Advanced → Disk image location** points to an E: directory. The test starts a temporary PostgreSQL 17 + pgvector container with a loopback-only port and synthetic inputs, then removes the container. CI runs the same command using its local Docker engine.

## Current schema

Run `pnpm db:migrate` as the migration owner before starting MCP, running the eval, or running the dream worker. The runner checks the owner-only `engram.schema_migrations` ledger and applies all pending files in order. This checkout ends at [`0021_main_brains.sql`](migrations/0021_main_brains.sql). It adds the person's main brains, every choice of a main brain for a note, the sorting runs that can be undone, and the view `engram.note_main_brains` with the choice that counts. `engram_app` can read and add rows, change a main brain's name, description, order and removal, and mark a run as undone. `engram_search` can only read the main brains and that view. `engram_dream` gets nothing, so the dream cannot change them. [`0020_chunk_repairs.sql`](migrations/0020_chunk_repairs.sql) adds one table that records which chunks `pnpm notes:repair` has finished, and one view that gives `engram_app` only the IDs of chunks left to repair. The search, dream and demo roles get neither. [`0019_lost_note_counts.sql`](migrations/0019_lost_note_counts.sql) adds one view of dropped-note totals that only `engram_app` can read. That role still cannot read `engram.chunk_reviews`. An installation at `0018` or later needs no bootstrap rerun. Only `pnpm notes:lost` depends on `0019`, only `pnpm notes:repair` on `0020`, and only main brains on `0021`. Check that the command reports a successful apply or `No pending migrations.` before starting a runtime command.

For a fresh database, follow [bootstrap and migration setup](#applying-migrations-later). For an existing installation, follow any applicable bootstrap steps below. Finish running workers before applying migrations and read the [dream upgrade notes](#dream-runner).

## Applying migrations later

For an existing Engram database, rerun the updated bootstrap as the bootstrap administrator before applying migration `0006`. It creates the credential-free `engram_search` role and allows the existing app login to switch to it. Continue using the existing connection strings.

1. Provision a dedicated Engram database. Apply the committed bootstrap with `psql -X -v ON_ERROR_STOP=1 --single-transaction --file db/bootstrap.sql` as the bootstrap administrator. Supply the host, database, and username through normal PostgreSQL client settings and let the client prompt for the password. The administrator needs permission to enable pgvector, administer roles and manage grants on the dedicated database and the extension schema. Configure the `engram_app` login credential separately from the SQL files.
2. Put the owner’s direct URL in `DATABASE_URL_DIRECT` in the repo-root `.env.local`, then run `pnpm db:migrate`. The owner must own the database or be authorized to create and own the `engram` schema. The runner records each applied filename and SHA-256 in the owner-only ledger. Add a new numbered SQL file for schema changes and keep applied files intact. Migration files execute inside the runner's transaction.
3. Put the least-privilege app URL in `DATABASE_URL` in the same local file. Update the active vector inside one transaction by clearing the previous row’s `is_active` first and setting it on the replacement. Vector and model fields are immutable to the app role.

T03 uses the disposable fixture for migration and runtime verification. Applying the schema to Neon is a separate step.

## Dream runner

Before applying `0008` to an existing installation, the bootstrap administrator
must rerun the updated `db/bootstrap.sql` transactionally as described above.
This provisions the restricted `NOLOGIN` role `engram_dream` and allows
`engram_app` to switch to it with SET only, without inheritance or administration.
The migration runner applies `0008_dream_runs.sql` as part of the current schema.
Existing connection strings stay the same.

The worker uses pooled `DATABASE_URL` and `SET LOCAL ROLE engram_dream`
inside every transaction. Its grants are:

- Schema usage on `engram` and the installed vector schema.
- Select on `eligible_note_vectors`, `dream_runs`, `dream_memberships` and
  `current_dream_memberships`, plus `singleton`, `revision` and
  `published_dream_run_id` on `library_state`.
- Execute on `start_dream_run`, `read_dream_input`, `stage_dream_memberships`,
  `publish_dream_run`, `fail_dream_run` and `expire_dream_runs`. These use
  static SQL, a fixed search path and owner permissions. Only the dream role
  receives runtime execution privileges.

### Upgrade from 0008 through 0012

An installation through `0008` already has the required roles. It can keep its
bootstrap and credentials. Finish any running T13 worker, then run the migration
runner through the [current schema](#current-schema) before deploying updated
search and worker code. Between `0009` and `0012`, the return columns of
`read_dream_input` and the staging payload change together.

The worker invokes the owner-defined publication function under
`engram_dream`. Only the function writes derived notes, copied vectors,
provenance, live memberships, lineage and the published snapshot. The
worker receives read access to `merges` and `merge_inputs` and retains its
function grants. Inspect the original IDs for every historical result with
the pooled app login using this read-only transaction.

```sql
BEGIN READ ONLY;
SET LOCAL ROLE engram_dream;
SELECT m.run_id, m.result_note_id, m.representative_note_id, i.input_note_id
FROM engram.merges m JOIN engram.merge_inputs i ON i.merge_id = m.id
ORDER BY m.run_id, m.result_note_id, i.input_note_id;
COMMIT;
```

Search reads `note_refs_with_state`, `eligible_note_vectors` and the new
`active_merge_inputs` mapping for citations and existing contradiction flags.
`0010` updates merge keys to include the embedding configuration while keeping
historical result IDs. Search also follows contradiction flags on superseded
results when their entire original group belongs to the current merge.
`0011` adds source labels to the dream input and marks existing merges for an
entity check. The next successful dream restores eligible originals from any
group it no longer proposes. Historical results and their lineage are retained.
`0012` caches pair decisions by note IDs, a digest of note text and source
metadata, and claim-policy version. The next updated dream rechecks eligible
legacy pairs. An equivalent cross-source pair needs matching names quoted
from both notes and a second equivalent verdict. The dream role can read
cached decisions. Its owner-defined publication function writes them together
with the snapshot.
The app login retains its ingest grants. The role switch limits operations
within the worker transaction. Both roles use the same login, so this does
not isolate processes that share that credential.

See [the worker guide](../workers/dream/README.md) for the command, status
codes and recovery. Verify locally with `pnpm test:storage`. Setting
`ENGRAM_EXPLAIN_SEARCH=1` also reports synthetic routing and candidate
query plans and warm timings.

### Upgrade from 0012 to 0013

An installation through `0012` already has the runtime roles. No bootstrap
rerun is needed. Finish running workers, apply `0013_contradictions.sql`
via the migration runner, then use the updated worker and core together.
The migration marks pending legacy runs stale. Policy 3 rechecks eligible
pairs in batches because a policy 2 rejection did not distinguish disagreement
from unrelated claims.

Only `engram_dream` can execute the staging and publication functions at
runtime. The latter inserts ordered original pairs into `contradictions`
and preserves any existing detection or resolution. The app and search
roles can read `visible_contradictions`. Only `engram_app` can execute
`resolve_contradiction(uuid,text)` at runtime. It updates an open flag
once with its reason and timestamp. No runtime role has direct write
access to the flag table.

### Upgrade from 0013 to 0014

Finish any running workers and run `pnpm db:migrate` to apply
`0014_grounded_conditions.sql`. The existing bootstrap and credentials still
apply. Deploy the updated worker and TypeScript bridge together. The migration
marks running legacy snapshots stale. The worker uses policy 4 to recheck
eligible pairs under the existing per-run limits.

### Upgrade from 0014 to 0015

Finish running workers, apply migrations through [`0015_grounded_merge_pairs.sql`](migrations/0015_grounded_merge_pairs.sql), then use the updated worker and TypeScript bridge together. The existing bootstrap and credentials still apply. The migration marks in-flight runs stale and keeps the published snapshot, merge lineage, contradiction resolutions, and older verdicts. Claim policy 6 uses its own cache and rechecks eligible pairs within the per-run budget. A successful run restores independently eligible originals from a group it can no longer confirm.

### Upgrade from 0015 to 0016

Finish running workers. Install the updated [worker dependencies](../AGENTS.md#commands-update-this-section-as-the-project-grows) in the existing worker venv and apply [0016](migrations/0016_named_brains.sql) with the migration runner. Deploy the worker and TypeScript bridge together. The existing roles and credentials suffice. There is no bootstrap step.

The migration marks running snapshots stale and preserves the published snapshot, lineage, prior decisions and resolutions. Existing named brains remain independently assigned. Only Inbox and automatically created brains participate in clustering. The first updated run builds the new centroid and label history. Historical rows in `dream_brains` describe publication time. Search continues to use live eligibility, including retirement and new imports.

## Source history

An installation already through migration `0006` can apply `0007` using the existing migration owner. The existing bootstrap provisions both runtime roles. Migration `0007` grants `engram_app` select and insert on the retirement record, with inserts limited to the source ID and reason. It grants `engram_search` read access to the source ID for eligibility checks.

Run `pnpm source:retire --source-id <id> --reason "<text>"` with the pooled `DATABASE_URL`. To publish a correction and retire its predecessor together, run `pnpm source:correct --previous-source-id <id> --source-key <key> <relative-path> --reason "<text>"` with the same connection and `ENGRAM_IMPORT_ROOT`. Correction uses the ingest provider and embedding configuration. Retry interrupted corrections with the same file, key, predecessor and reason to resume from saved checkpoints.

Use core's `getSourceHistory({ sourceId }, { pool })` to read the retirement date and reason, version links, and stored notes with their passage references.
