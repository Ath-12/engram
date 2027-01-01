# Engram handover · 1 January 2027

## Source reading

`claude/source-reading` starts at `origin/next` commit `b3ca736`, the merge of [#64](https://github.com/Ath-12/engram/pull/64). The worktree is `E:\Projects\Engram-source-reading`. The branch is pushed without a pull request. [Evidence](../evidence/EVIDENCE.md#2027-01-01--open-the-source-behind-a-note). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- [Results](../eval/source-reading/RESULTS.md): five notes plus two opened sources found 31 of 48 holdout answers at 652 tokens. Five notes found 18 at 183 tokens.
- New read-only MCP tool [`read_source_passage`](adr/0003-mcp-contract.md). It finds the original by its hash under `ENGRAM_IMPORT_ROOT` and stores nothing. Search is unchanged. No migration or new dependency.
- The `engram-memory` skill says when to open a source.
- [`private.ts`](../eval/source-reading/private.ts) compares four searches on the real library. Only Atharva runs it.

## Decisions

- Build the winner only. No section trees, passage search or context graph.
- The holdout set is used up. Do not run it again for a new method.

## Open

- PageIndex did not run, because the command-line Claude login had expired. Nothing can be said about the friend's claim yet.
- The tool is tested on made-up data and disposable Postgres, not on the real library.
- On this PC `pnpm test` can fail when all packages run at once. One MCP failure was seen that way, probably a timeout under load. `pnpm -r --workspace-concurrency=1 test` passes.

## Exact next task

Atharva signs in with `claude auth login`. Then run `eval/source-reading/pageindex_run.py` with `index` and `ask`, grade the pages it opened with a blind grader, and add the numbers to the results.
