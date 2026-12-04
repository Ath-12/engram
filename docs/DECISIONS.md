# Decisions

Append new decisions at the end of this log.

| Date | Decision | Reason | Link |
| --- | --- | --- | --- |
| 2026-12-04 | Push the first scaffold directly to `main` and route later changes through pull requests, one feature or fix at a time. | Establish the repository and keep later changes reviewable. | [Working rules](../AGENTS.md#working-rules), [first PR](https://github.com/Ath-12/engram/pull/1) |
| 2026-12-04 | Use strict TypeScript on Node 22 with pnpm workspaces, Next.js for the dashboard, and Python 3.13 only for the dream worker. TypeScript creates embeddings and the worker reads stored vectors. | Give the core one embedding path and let the worker consume the same stored vectors for clustering. | [Repo layout](../AGENTS.md#repo-layout-target), [tech rules](../AGENTS.md#tech-rules) |
| 2026-12-04 | Expose the core over MCP using stdio first, with HTTP later. | Support local agent integration before adding a network transport. | [Repo layout](../AGENTS.md#repo-layout-target) |
| 2026-12-04 | Use Postgres with pgvector, with Neon for development and support for self-hosted Postgres. Apply schema changes through SQL migration files and use the development Neon MCP server only to inspect the Engram project. | Keep schema changes reproducible across hosted and self-hosted deployments. | [Tech rules](../AGENTS.md#tech-rules) |
| 2026-12-04 | Give the app a pooled, least-privilege connection and reserve the direct owner connection for migrations. | Keep schema privileges out of the application’s runtime connection. | [Environment example](../.env.example), [tech rules](../AGENTS.md#tech-rules) |
| 2026-12-04 | Route LLM calls through one core interface and try providers in the order set by `LLM_PROVIDERS`, with Groq first and local Ollama as fallback. | Make provider order configurable and keep fallback behavior in one place. | [Tech rules](../AGENTS.md#tech-rules) |
| 2026-12-04 | Let the nightly dream cycle merge duplicates with provenance, flag contradictions, and re-cluster. Require human approval for deletion. | Keep memory maintenance automatic while preserving provenance and human control of deletion. | [What Engram is](../AGENTS.md#what-engram-is), [tech rules](../AGENTS.md#tech-rules) |
| 2026-12-04 | Report tokens returned on every retrieval against a full-dump baseline. | Make token savings measurable for each retrieval. | [What Engram is](../AGENTS.md#what-engram-is) |
| 2026-12-04 | Keep model files and caches on E: under `MODEL_CACHE_DIR`, keep the Python environment inside the worker, and avoid global installs. Read credentials only from environment variables. | Respect the Windows machine’s limited C: drive space and keep secrets out of source and logs. | [Tech rules](../AGENTS.md#tech-rules), [environment example](../.env.example) |
