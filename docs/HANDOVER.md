# Handover

## Date

2026-12-08

## Merged into main

| Prompt | Result |
| --- | --- |
| P0 | Repository setup, project rules, and initial evidence. [PR #1](https://github.com/Ath-12/engram/pull/1) · [PR #2](https://github.com/Ath-12/engram/pull/2) |
| P1 | Problem statement, user stories, and glossary. [PR #3](https://github.com/Ath-12/engram/pull/3) |
| P2 | Private-corpus inventory and provisional chunk sizing. [PR #4](https://github.com/Ath-12/engram/pull/4) |
| P3 | Architecture, ADRs, and Core/Signature/Stretch cut lines. [PR #5](https://github.com/Ath-12/engram/pull/5) |
| P4 | Golden set and standalone scorer. The frozen snapshot has 16 files and 303,623 `o200k_base` tokens. [PR #6](https://github.com/Ath-12/engram/pull/6) · [Evaluation guide](../eval/README.md) |
| P5 | Pinned monorepo scaffold, tests, lint, and pull-request CI. [PR #7](https://github.com/Ath-12/engram/pull/7) |
| P6 | Portable PostgreSQL and pgvector storage, least-privilege grants, and transactional, checksummed migrations. [PR #8](https://github.com/Ath-12/engram/pull/8) · [Passing CI run](https://github.com/Ath-12/engram/actions/runs/47709101326) |

## Current state

- The verified base for this handover is `main` at `24cb84c`, the P6 merge commit. [Commit](https://github.com/Ath-12/engram/commit/24cb84c5a427957ec79d20ad3ff47cfebab258d7)
- Storage passed its disposable PostgreSQL 17 and pgvector integration checks. Applying the schema to Neon is a separate step. [Storage guide](../db/README.md)
- P7/T04 has a local implementation on `codex/engram-chunking` awaiting publication review. The current main branch contains the scaffold and storage foundation.

## Next tasks

Use the original playbook prompts and the corresponding backlog acceptance checks. Progress these tracks in parallel.

| Prompt | Backlog | Work |
| --- | --- | --- |
| P7 | T04 | Corpus ingest and chunking. Review the existing local commit before publication. |
| P8 | T05 | Environment-configured LLM provider switch, bounded retries, and Ollama fallback. |
| P10 | T07 | Local TypeScript embeddings with a pinned model and explicit input limits. |

After those three tracks, run **P9 (T06), Distillation with citations**. T08 connects chunking, providers, distillation, embeddings, and storage in the resumable ingest flow. T09 connects live retrieval to the golden scorer. [Core backlog](BACKLOG.md#core--due-december-14-2026)

## Decisions and open items

- Ollama cold start took ~115 s vs a 60 s attempt deadline; T08 must warm the fallback model before long imports.
- Use the pooled least-privilege role for the app and the direct owner connection for committed migrations. Verify that Docker Desktop's disk image is on E: before running the disposable storage test. [Storage guide](../db/README.md)
- Keep the private dashboard local and use only synthetic data in a dedicated Neon project for the public demo. Keep the real corpus and filename mappings outside the repository. [Decision log](DECISIONS.md)
- Validate source hashes before reporting retrieval scores against the frozen snapshot. The T04 token count checks the denominator. Retrieval quality and the chunk-size settings still need evaluation once T09 connects search. [Data inventory](DATA.md) · [Core backlog](BACKLOG.md#core--due-december-14-2026)
- Chunking the full corpus takes ~26 s (slowest file ~10 s); revisit if ingest latency matters.
- Keep caches and model files on E: and use the worker's local Python virtual environment. Read credentials from environment variables. [Project rules](../AGENTS.md)
