# Handover

## Date

2026-12-05

## Done this session

- P1 merged the first-user problem statement, 12 user stories, glossary, and evidence into GitHub `main`. [PR #3](https://github.com/Ath-12/engram/pull/3)
- P2 inventoried the private sample corpus locally. The public report has 16 rows with neutral IDs and reports 297,521 tokens. [Data inventory](DATA.md)

## Current state

- `codex/engram-data-inventory` started from `main` after the P1 merge. This branch contains the P2 inventory script, report, and evidence.
- Application implementation and project test and lint scripts are still pending. The inventory uses a pinned tokenizer installed locally on E:.

## Decisions

- Use 297,521 tokens as the starting whole-library baseline for this sample snapshot. Keep the searched-brain baseline as a separate comparison.
- Start by testing a target of 600 tokens per chunk with an 800-token cap, preserving section and paragraph boundaries where practical. Validate retrieval on the P4 golden set.
- Keep source files outside the repository and restrict the real-name mapping to local console output.

## Open questions and risks

- Counts use `o200k_base`. The model used for processing may tokenize the same text differently.
- Keyword topic guesses are approximate. Chunk size still needs to be evaluated against retrieval quality.

## Next task

Run **P3** using the exact prompt from the original challenge playbook. Use the P2 inventory as context and follow the plan approval rule in [AGENTS.md](../AGENTS.md).

## Warnings

- Keep credentials in environment variables and reserve the direct database connection for SQL migrations.
- Keep packages, caches, and model files on E:. Use `MODEL_CACHE_DIR` for model files and `workers/dream/.venv` for the Python environment.
