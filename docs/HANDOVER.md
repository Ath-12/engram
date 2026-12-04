# Handover

## Date

2026-12-04

## Done this session

- Initialized the public repository and added the project instructions, README, MIT license, ignore rules, environment example, PR template, and documentation and evidence scaffold. [Initial setup commit](https://github.com/Ath-12/engram/commit/4bdfc6d6cd0af4e00f3b2f7bfd1b9af93bfdd5ac)
- Recorded Atharva’s judgement verbatim, added the screenshot, and linked it from the setup evidence entry. [Evidence commit](https://github.com/Ath-12/engram/commit/051eafaea08a97400a83514f5860e7c15083c554) · [Merged PR #1](https://github.com/Ath-12/engram/pull/1)
- Completed the session handover and decisions log. [Closeout branch commits](https://github.com/Ath-12/engram/commits/docs/setup-evidence)

## Current state

- GitHub `main` contains the scaffold and the completed setup evidence through [the PR #1 merge commit](https://github.com/Ath-12/engram/commit/e474a73405ccf1459735155546bbf236d35d7ef1).
- The closeout uses `docs/setup-evidence`, the current local branch, based on that merge commit. GitHub deleted the earlier remote branch after merging PR #1. The closeout push recreates it for review. The local `main` still points at the initial setup commit.
- Application implementation has yet to begin. The repository has no package manifest or test and lint scripts.

## Decisions

- The initial setup went directly to `main`. Subsequent changes go through pull requests.
- The initial technical decisions cover the TypeScript and Python split, MCP transports, Postgres with pgvector, ordered LLM providers, memory retention, token accounting, and local caches. See [the dated decisions log](DECISIONS.md).

## Open questions and risks

- The playbook text for P1 was neither supplied in this session nor found in the repository. Use the original challenge playbook for its exact instructions.
- Until the closeout is merged, `main` still carries the starter handover.

## Next task

Run **P1** from the Engram build challenge playbook. Use the exact prompt from the playbook and follow the approval step in [AGENTS.md](../AGENTS.md) if the task touches more than two files or makes a design choice.

## Warnings

- Check GitHub’s current `main` and the closeout PR before starting a new branch.
- Keep credentials in environment variables and out of Git and logs. Use the direct database connection only for SQL migrations.
- Keep model files and caches on E: under `MODEL_CACHE_DIR`. Keep the Python environment at `workers/dream/.venv` and avoid global installs.
