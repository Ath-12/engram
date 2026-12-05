# Handover

## Date

2026-12-05

## Done this session

- P3 designed and recorded the approved architecture, three ADRs, and a 24-task backlog. [Architecture](ARCHITECTURE.md) · [Backlog](BACKLOG.md) · [Architecture commit](https://github.com/Ath-12/engram/commit/ffffb118b76c2f39b8a7e54ad7dadff4cbf06ce1)
- Completed the Plan evidence with Atharva’s judgement and both screenshots. [Evidence entry](../evidence/EVIDENCE.md#2026-12-05--design-engram-architecture-and-milestones)

## Current state

- GitHub `main` is at `46fdc9a`, the P2 data inventory merge. Review P3 on `codex/engram-architecture` against that base. [P2 PR #4](https://github.com/Ath-12/engram/pull/4) · [P3 branch comparison](https://github.com/Ath-12/engram/compare/main...codex/engram-architecture)
- Application implementation and project test and lint commands are pending. The docs checks covered the Mermaid diagram, links, story coverage, tool contracts, and token calculations. `pnpm test` found no project manifest and `pnpm lint` found no lint command.

## Decisions

- Run the private dashboard locally. Use a separate Neon project containing only synthetic fixtures for the public Vercel demo.
- Withdraw merges affected by source retirement and restore independently supported originals with surviving citations. [Decision log](DECISIONS.md)
- Core is due December 14 and Signature December 21. Keep end-to-end MCP and proof accounting in Core and protect the isolated judge demo in Signature. [Milestone cut lines](ARCHITECTURE.md#milestone-cut-lines)

## Open questions and risks

- Check the initial 600-token chunk target, 800-token cap, and search ranking against the P4 golden set. The P2 inventory's 297,521-token library baseline is specific to that source snapshot and `o200k_base`. [Data inventory](DATA.md)
- Groq quotas may slow long imports, and small libraries may lack enough evidence for distinct clusters. The plan uses resumable ingest and keeps early notes searchable in `Inbox`. [Deployment and risks](ARCHITECTURE.md#deployment-and-risks)

## Next task

Run **P4 · Golden set** using its prompt from the original challenge playbook. It maps to **T02** in the backlog. Define representative tasks and expected source-linked claims, then check the recall@5 scorer against hand-calculated results. The golden set can be authored before the P5 scaffold. [Core backlog](BACKLOG.md#core--due-december-14-2026) · [Working rules](../AGENTS.md#working-rules)

## Warnings

- Keep credentials in environment variables and reserve the direct database connection for SQL migrations.
- Keep packages, caches, and model files on E:. Use `MODEL_CACHE_DIR` for model files and `workers/dream/.venv` for the Python environment.
- Keep real source files and filename mappings local. Use synthetic fixtures for public evidence and demo data.
