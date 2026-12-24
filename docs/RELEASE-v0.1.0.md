# Engram v0.1.0

Engram is a shared memory layer for AI agents. Import documents once, retrieve cited notes by task, and inspect how much source context the retrieval returns.

Try the [live demo](https://engram.builtbyatharva.com) with synthetic demo data, or follow the [quickstart](https://github.com/Ath-12/engram/blob/v0.1.0/README.md) to run your own library.

## Install the MCP server

Find Engram Galaxy on [npm](https://www.npmjs.com/package/engram-galaxy) and the [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=engram-galaxy). Use Node.js 22.17+.

```sh
npm install -g engram-galaxy@0.1.0
engram-galaxy setup
engram-galaxy
```

Run setup in a terminal with the direct, non-pooled administrator URL for a dedicated PostgreSQL database with pgvector 0.7.0 or newer. Set your MCP client command to `engram-galaxy` with no arguments. [Setup and password recovery](https://github.com/Ath-12/engram/blob/main/packages/galaxy/README.md)

## Highlights

- Resumable Markdown and plain-text ingestion, evidence-linked distillation and local embeddings.
- Library-wide search by default with citations and token comparisons. Pass `brain_id` to search one brain.
- Seven stdio tools: `search_memory`, `list_brains`, `get_brain`, `add_memory`, `ingest_source`, `prepare_source`, `submit_notes`. The last two use the connected agent without a provider key.
- Dream maintenance that organizes memories into named brains, merges eligible duplicates with lineage and flags disagreements for human review.
- Private search dashboard and interactive 3D brain map, plus a scheduled dream workflow for the public synthetic demo.
- Frozen golden retrieval set and v2 cited phrase scorer with coverage reporting.

## Measured synthetic demo result

One local search of the checked-in pottery fixtures after `pnpm demo:seed` returned 695 tokens against a 5,765-token whole-library baseline (87.9% saved) and a 1,006-token contributing-brains baseline (30.9% saved). This measurement includes returned citation content and can vary across fresh seeds.

The table below compares two runs on my real library, separate from the synthetic pottery demo. It covered 22 questions using 14 of 16 frozen files. Two files changed after the freeze and were excluded.

| Right source in the top 5 | Before (`3dad6c3`) | Library-wide search (`f4030c7`) |
| ------------------------- | -----------------: | ------------------------------: |
| Covered questions         |     10/22 (45.45%) |                  14/22 (63.64%) |
| All answerable questions  |     10/27 (37.04%) |                  14/27 (51.85%) |

Exact cited phrase recall@5 is still 0.00%. Both runs passed 0/3 empty queries because all three returned notes.

## Requirements and limitations

File imports require Windows or Linux. For the dream cycle, dashboard and 3D map, use the full repository with Node.js `22.17.0`, pnpm `12.26.0`, CPython `3.13.6`, PostgreSQL with pgvector, and an LLM provider for server-authored imports and dream maintenance. Engram currently targets one user's memory library. Importing and adding memories are explicit actions, retrieval can miss relevant claims, and hosted LLM configurations send content to the selected provider.

See the [changelog](https://github.com/Ath-12/engram/blob/v0.1.0/CHANGELOG.md) for changes and merged PR references and the [privacy model](https://github.com/Ath-12/engram/blob/v0.1.0/docs/PROBLEM.md#where-the-data-goes) for data handling details.

Licensed under MIT.
