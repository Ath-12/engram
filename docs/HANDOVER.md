# Engram handover · 2 January 2027

## Test of better matching

`claude/better-matching` starts at `origin/next` commit `9a8c62c`, the merge of [#67](https://github.com/Ath-12/engram/pull/67). The worktree is `E:\Projects\Engram-better-matching`. The branch is pushed and has no pull request. [Evidence](../evidence/EVIDENCE.md#2027-01-02--test-better-matching). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- Compared three embedding models, each with and without the file title and section heading. [Rules](../eval/better-matching/README.md) · [Results](../eval/better-matching/RESULTS.md).
- **Index B passed:** today's model with the title and heading added. On 48 new questions, 10 notes reached the key chunk for 45 against 41 today. The two new models did no better than B on tuning.
- Wrote a private check that compares both on the real library and prints only counts. It is tested on made-up data only.
- Removed the worktrees of #66 and #67. Their scratch files are in `E:\Projects\Engram\.cache\removed-worktrees`.

Production search, the database, the stored embeddings and the dream are unchanged.

## Decisions

- No new embedding model.
- B is not built. The margin was exactly the 4 questions that it needed, and 5 gained against 1 lost can happen by chance.
- The 48 questions in `eval/better-matching` are now used data.

## Open

- The private check has not run. On the real library, 10 notes reach a right file for 12 of 19 questions.
- Hand-written notes and notes from several files are untested with B.
- [What switching to B needs](../eval/better-matching/RESULTS.md#if-you-decide-to-switch-to-b), including a migration, a new cutoff and a decision about the dream.
- Keep `E:\model-cache\Xenova\multilingual-e5-small` and `bge-small-en-v1.5` until the private check has run. Keep the `Engram-source-reading` worktree for the files in its `.cache`.
- Still open from #67: no live agent has used `needs`, `read_source_passage` has not been tried on the real library, and the worksheet from #65 has not been graded.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Atharva runs the private check and decides whether B is worth building:

```powershell
node --env-file=E:/Projects/Engram/.env.local --experimental-transform-types --no-warnings E:/Projects/Engram-better-matching/eval/better-matching/private.ts
```
