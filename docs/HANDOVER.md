# Engram handover · 2 January 2027

## Test of better matching

`claude/better-matching` starts at `origin/next` commit `9a8c62c`, the merge of [#67](https://github.com/Ath-12/engram/pull/67). The worktree is `E:\Projects\Engram-better-matching`. [Draft #68](https://github.com/Ath-12/engram/pull/68) is open into `next`. [Evidence](../evidence/EVIDENCE.md#2027-01-02--test-better-matching). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- Compared three embedding models, each with and without the file title and section heading. [Rules](../eval/better-matching/README.md) · [Results](../eval/better-matching/RESULTS.md).
- **Index B**, today's model with the title and heading added, passed the holdout. On 48 new questions, 10 notes reached the key chunk for 45 against 41 today. The two new models did no better than B on tuning.
- **B lost the private check**, which Atharva ran on the real library with 19 questions. A right file was in the top 5 for 7 questions against 10 today (2 gained, 5 lost), and in the top 10 for 10 against 12 (1 gained, 3 lost).
- Removed the worktrees of #66 and #67. Their scratch files are in `E:\Projects\Engram\.cache\removed-worktrees`.

Production search, the database, the stored embeddings and the dream are unchanged.

## Decisions

- No new embedding model.
- B is not built, and search stays as it is. Atharva's rule, set before the private check, needed at least 3 gained and at most 1 lost in the top 10.
- The 48 questions in `eval/better-matching` are now used data.

## Open

- On the real library, 10 notes still reach a right file for only 12 of 19 questions. Why B did worse there is not known.
- The private check has run, so `E:\model-cache\Xenova\multilingual-e5-small` and `bge-small-en-v1.5` are no longer needed. Atharva can delete them. Keep the `Engram-source-reading` worktree for the files in its `.cache`.
- Still open from #67: no live agent has used `needs`, `read_source_passage` has not been tried on the real library, and the worksheet from #65 has not been graded.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Test searching the original text beside the notes: does it reach the right file more often than notes alone on the real library? Propose a plan with pass marks first and wait for approval.
