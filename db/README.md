# Engram storage

T03 stores source versions, chunk checkpoints, notes, citations, and embeddings in the `engram` schema. Original sources stay outside the database. Offsets are zero-based, end-exclusive UTF-8 bytes. Ingest and distillation validate the offsets against the original bytes.

## Disposable test

Run `pnpm test:storage` from the repository root with a Linux Docker engine available. On this Windows machine, first verify **Docker Desktop → Settings → Resources → Advanced → Disk image location** points to an E: directory. The test starts a temporary PostgreSQL 17 + pgvector container with a loopback-only port and synthetic inputs, then removes the container. CI runs the same command using its local Docker engine.

## Applying migrations later

For an existing Engram database, rerun the updated bootstrap as the bootstrap administrator before applying migration `0006`. It creates the credential-free `engram_search` role and allows the existing app login to switch to it. Continue using the existing connection strings.

1. Provision a dedicated Engram database. Apply the committed bootstrap with `psql -X -v ON_ERROR_STOP=1 --single-transaction --file db/bootstrap.sql` as the bootstrap administrator. Supply the host, database, and username through normal PostgreSQL client settings and let the client prompt for the password. The administrator needs permission to enable pgvector, administer roles and manage grants on the dedicated database and the extension schema. Configure the `engram_app` login credential separately from the SQL files.
2. Put the owner’s direct URL in `DATABASE_URL_DIRECT` in the repo-root `.env.local`, then run `pnpm db:migrate`. The owner must own the database or be authorized to create and own the `engram` schema. The runner records each applied filename and SHA-256 in the owner-only ledger. Add a new numbered SQL file for schema changes and keep applied files intact. Migration files execute inside the runner's transaction.
3. Put the least-privilege app URL in `DATABASE_URL` in the same local file. Update the active vector inside one transaction by clearing the previous row’s `is_active` first and setting it on the replacement. Vector and model fields are immutable to the app role.

T03 uses the disposable fixture for migration and runtime verification. Applying the schema to Neon is a separate step.
