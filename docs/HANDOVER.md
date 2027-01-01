# Engram handover · 2 January 2027

## Original text search and rewording

`claude/original-text-search` starts at `origin/next` commit `3d48b43`, the merge of [#69](https://github.com/Ath-12/engram/pull/69). The worktree is `E:\Projects\Engram-original-text-search`. [Draft #70](https://github.com/Ath-12/engram/pull/70) is open into `next`. [Evidence](../evidence/EVIDENCE.md#2027-01-02--test-searching-the-original-text). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- Compared today's 10 notes (N10) with 5 notes and 2 passages (M1) and with 3 notes and 3 passages (M2). [Rules](../eval/original-text/README.md) · [Results](../eval/original-text/RESULTS.md).
- **M1 was chosen on tuning and passed the check.** It held the evidence for 38 of 48 questions against 30, with 9 gained and 1 lost, at 565 tokens against 439.
- Wrote a private check that compares N10 and M1 on the whole real library and writes a worksheet for hand grading. It was tested on made-up data only.
- **M1 failed the private check**, which Atharva ran on the real library. It stated the expected fact for 8 of 19 questions against 7 (2 gained, 1 lost). Neither answered 10. Three close calls were marked against M1, and the grading was not blind.
- **Taught agents to reword.** The `search_memory` description, the `engram-memory` skill and the MCP README now ask for 2 to 4 wordings of one question, or one question per thing for a task, and one more search before saying "not found". The description went from 59 to 77 tokens.
- This follows [one chat on the same 19 questions](../eval/original-text/RESULTS.md#the-same-questions-in-a-chat): 13 right, 2 partly right, 1 wrong and 3 "Not found".

The search code, the input schema, the database and the dream are unchanged.

## Decisions

- Original text search is not built. Atharva's rule, set before the private check, needed at least 4 more answers and at most 1 lost.
- Agents reword questions through guidance only. Atharva's rule was at least 11 right and at most 1 wrong.

## Open

- No chat has used the new description and skill yet. The good result came from one run before they were written.
- The private worksheet and key are saved in `E:\Projects\Engram\.cache\kept\original-text-eval`. They stay out of Git. Remove this worktree after #70 is merged.
- On tuning, M1 found fewer structured documents than N10 (22 against 24 of 36). On the check it found one more.
- `E:\Projects\Engram` is still at `9a8c62c`, before #68 and #69. The worktree `E:\Projects\Engram-shared-caches` can be removed, because #69 is merged.
- The worksheet from #65 has not been graded. It is in `E:\Projects\Engram\.cache\kept\source-reading-eval`.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Improve the brains map. It needs Atharva's list of main brains first, so ask for that list before planning.
