# Engram v0.1.0

Engram is a shared memory layer for AI agents. Import documents once, retrieve cited notes by task, and inspect how much source context the retrieval returns.

Try the [live demo](https://engram.builtbyatharva.com) with synthetic demo data, or follow the [quickstart](https://github.com/Ath-12/engram/blob/v0.1.0/README.md) to run your own library.

## Highlights

- Resumable Markdown and plain-text ingestion, evidence-linked distillation and local embeddings.
- PostgreSQL with pgvector, brain-scoped retrieval and token comparisons against the whole searchable library and searched brain.
- Stdio MCP tools for connected agents to search and browse memory, save notes, and import files.
- Dream maintenance that organizes memories into named brains, merges eligible duplicates with lineage and flags disagreements for human review.
- Private search dashboard and interactive 3D brain map, plus a scheduled dream workflow for the public synthetic demo.
- Frozen golden retrieval set and v2 cited phrase scorer with coverage reporting.

## Measured synthetic demo result

One local search of the checked-in pottery fixtures after `pnpm demo:seed` returned 695 tokens against a 5,765-token whole-library baseline (87.9% saved) and a 1,006-token searched-brain baseline (30.9% saved). This measurement includes returned citation content and can vary across fresh seeds.

Both runs used the same library. It covered 22 questions using 14 of 16 frozen files. Two files changed after the freeze and were excluded.

| Right source in the top 5 | Before (`3dad6c3`) | Library-wide search (`f4030c7`) |
| ------------------------- | -----------------: | ------------------------------: |
| Covered questions         |     10/22 (45.45%) |                  14/22 (63.64%) |
| All answerable questions  |     10/27 (37.04%) |                  14/27 (51.85%) |

Exact cited phrase recall@5 is still 0.00%. Both runs passed 0/3 empty queries because all three returned notes.

## Requirements and limitations

Use Node.js `22.17.0`, pnpm `12.26.0`, CPython `3.13.6`, PostgreSQL with pgvector, and a configured LLM provider. Engram currently targets one user's memory library. Importing and adding memories are explicit actions, retrieval can miss relevant claims, and hosted LLM configurations send content to the selected provider.

See the [changelog](https://github.com/Ath-12/engram/blob/v0.1.0/CHANGELOG.md) for changes and merged PR references and the [privacy model](https://github.com/Ath-12/engram/blob/v0.1.0/docs/PROBLEM.md#where-the-data-goes) for data handling details.

Licensed under MIT.
