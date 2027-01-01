# Engram handover · 2 January 2027

## Test of searching the original text

`claude/original-text-search` starts at `origin/next` commit `3d48b43`, the merge of [#69](https://github.com/Ath-12/engram/pull/69). The worktree is `E:\Projects\Engram-original-text-search`. [Draft #70](https://github.com/Ath-12/engram/pull/70) is open into `next`. [Evidence](../evidence/EVIDENCE.md#2027-01-02--test-searching-the-original-text). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- Compared today's 10 notes (N10) with 5 notes and 2 passages (M1) and with 3 notes and 3 passages (M2). [Rules](../eval/original-text/README.md) · [Results](../eval/original-text/RESULTS.md).
- **M1 was chosen on tuning and passed the check.** It held the evidence for 38 of 48 questions against 30, with 9 gained and 1 lost, at 565 tokens against 439.
- Wrote a private check that compares N10 and M1 on the whole real library and writes a worksheet for hand grading. It was tested on made-up data only.
- **M1 failed the private check**, which Atharva ran on the real library. It stated the expected fact for 8 of 19 questions against 7 (2 gained, 1 lost). Neither answered 10. Three close calls were marked against M1, and the grading was not blind.

Production search, the database, the MCP tools and the dream are unchanged.

## Decisions

- Original text search is not built. Atharva's rule, set before the private check, needed at least 4 more answers and at most 1 lost.

## Open

- The worksheet and key go to `.cache\eval\` of this worktree. Save them before the worktree is removed.
- On tuning, M1 found fewer structured documents than N10 (22 against 24 of 36). On the check it found one more.
- `E:\Projects\Engram` is still at `9a8c62c`, before #68 and #69. The worktree `E:\Projects\Engram-shared-caches` can be removed, because #69 is merged.
- Still open from #67: no live agent has used `needs`, and `read_source_passage` has not been tried on the real library. The worksheet from #65 has not been graded. It is in `E:\Projects\Engram\.cache\kept\source-reading-eval`.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Teach agents to reword a question when they search.
