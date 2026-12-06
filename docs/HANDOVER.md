# Handover

## Date

2026-12-06

## Done this session

- P3 designed and recorded the approved architecture, three ADRs, and a 24-task backlog. [Architecture](ARCHITECTURE.md) · [Backlog](BACKLOG.md) · [Architecture commit](https://github.com/Ath-12/engram/commit/ffffb118b76c2f39b8a7e54ad7dadff4cbf06ce1)
- Completed the Plan evidence with Atharva’s judgement and both screenshots. [Evidence entry](../evidence/EVIDENCE.md#2026-12-05--design-engram-architecture-and-milestones)

## Current state

- P3 merged into `main` at `2a29f8e` in [PR #5](https://github.com/Ath-12/engram/pull/5).
- P4 / T02 is complete on `codex/engram-golden-set` and ready for review. The branch has 30 queries, a metrics guide, a loader stub, and a standalone scorer checked against hand calculations. The 16-file P4 snapshot totals 303,623 tokens with `o200k_base`. [Golden set](../eval/golden.yaml) · [Data inventory](DATA.md)
- Application implementation and project test and lint commands are pending. The docs checks covered the Mermaid diagram, links, story coverage, tool contracts, and token calculations. `pnpm test` found no project manifest and `pnpm lint` found no lint command.

## Decisions

- Run the private dashboard locally. Use a separate Neon project containing only synthetic fixtures for the public Vercel demo.
- Withdraw merges affected by source retirement and restore independently supported originals with surviving citations. [Decision log](DECISIONS.md)
- Core is due December 14 and Signature December 21. Keep end-to-end MCP and proof accounting in Core and protect the isolated judge demo in Signature. [Milestone cut lines](ARCHITECTURE.md#milestone-cut-lines)

## Open questions and risks

- Check the initial 600-token chunk target, 800-token cap, and search ranking against the frozen P4 snapshot. Verify the source hashes before reporting scores. [Data inventory](DATA.md)
- Groq quotas may slow long imports, and small libraries may lack enough evidence for distinct clusters. The plan uses resumable ingest and keeps early notes searchable in `Inbox`. [Deployment and risks](ARCHITECTURE.md#deployment-and-risks)

## Next task

After reviewing **P4 · Golden set**, run **P5 · Scaffold (T01)** from the original challenge playbook. Wire the scorer to retrieval in T09. [Evaluation guide](../eval/README.md) · [Core backlog](BACKLOG.md#core--due-december-14-2026)

## Warnings

- Keep credentials in environment variables and reserve the direct database connection for SQL migrations.
- Keep packages, caches, and model files on E:. Use `MODEL_CACHE_DIR` for model files and `workers/dream/.venv` for the Python environment.
- Keep real source files and filename mappings local. Use synthetic fixtures for public evidence and demo data.
