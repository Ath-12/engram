# Engram handover · 1 January 2027

## Compact search replies

`claude/compact-search` starts at `origin/next` commit `19c0cdd`, the merge of [#65](https://github.com/Ath-12/engram/pull/65). The worktree is `E:\Projects\Engram-compact-search`. [Draft #66](https://github.com/Ath-12/engram/pull/66) is open into `next`. [Evidence](../evidence/EVIDENCE.md#2027-01-01--compact-search-replies-with-ten-notes). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- `search_memory` returns a compact reply with 10 notes by default. `full: true` gives the earlier reply. [Contract](adr/0003-mcp-contract.md#result-fields-and-behavior). No migration, new dependency or version bump.
- [Results](../eval/compact-search/RESULTS.md): 10 compact notes cost 758 tokens on average. Five in the earlier format cost 1,256. Ten reached the key chunk for 77 of 96 questions, five for 69.
- Neither a limit of 2 notes per file nor a keyword ranking earned a holdout. None was run.
- [`private.ts`](../eval/compact-search/private.ts) compares 5 notes, 10 notes and the per-file limit on the real library. It is tested on made-up data only.
- AGENTS.md, the pull request template and the evidence log have simpler rules.

## Decisions

- Core search, the dashboard, retrieval history and evaluations keep their default of 5 notes and their own token count. That count is not comparable with the compact one.
- The sets in `eval/source-reading` and `eval/compact-search` are used data. A new method needs a fresh holdout.

## Open

- Ten notes did not reach more right files than five on the public sets. The private check shows whether they do on real files.
- The private worksheet from #65 has not been graded, and `read_source_passage` has not been tried on the real library.
- The agents use the new reply only after this branch is merged and their MCP servers restart.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Atharva runs the private check and decides whether to merge [#66](https://github.com/Ath-12/engram/pull/66):

```powershell
node --env-file=E:/Projects/Engram/.env.local --experimental-transform-types --no-warnings E:/Projects/Engram-compact-search/eval/compact-search/private.ts
```
