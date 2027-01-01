# Engram handover · 1 January 2027

## One search for a whole task

`claude/task-search` starts at `origin/next` commit `c1d08b1`, the merge of [#66](https://github.com/Ath-12/engram/pull/66). The worktree is `E:\Projects\Engram-task-search`. [#67](https://github.com/Ath-12/engram/pull/67) is open into `next`. [Evidence](../evidence/EVIDENCE.md#2027-01-01--one-search-for-a-whole-task). The agent ran nothing on Neon, the private library, Groq or Ollama.

Done:

- `search_memory` accepts `query` or 2 to 4 `needs`, and replies with one short text. `full: true` is unchanged and works with `query` only. [Format](../packages/mcp/README.md#search-replies) · [Contract](adr/0003-mcp-contract.md#result-fields-and-behavior). No migration, new dependency, or change to ranking or the cutoff.
- `read_source_passage` accepts the 8-character IDs from the reply.
- [Results](../eval/task-search/RESULTS.md): 10 notes cost 433 tokens on average, against 758 before. One `needs` call covered 29 of 31 needs, one search 22. The test was not blind.
- The tool description and the [skill](../.agents/skills/engram-memory/SKILL.md) tell agents to split a task and to check whether the notes answer each need.
- `pnpm library:counts` counts notes and files in Devanagari. It is tested on made-up data only.

## Decisions

- One call writes one retrieval log. It does not record which need found which note, because that needs a migration.
- Core search, the dashboard, retrieval history and evaluations keep their own token count. It is not comparable with the one in the reply.
- The sets in `eval/source-reading`, `eval/compact-search` and `eval/task-search` are used data.

## Open

- No live agent has used `needs` yet. The test used needs that Claude wrote by hand.
- The low cutoff almost always returns some notes, so a missing subject rarely shows as `nothing found`.
- `read_source_passage` has not been tried on the real library, and the private worksheet from #65 has not been graded.
- Agents use the new reply only after this branch is merged and their MCP servers restart. Anything that reads the JSON fields from #66 must switch.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that.

## Exact next task

Atharva runs the count and decides whether to merge [#67](https://github.com/Ath-12/engram/pull/67):

```powershell
node --env-file=E:/Projects/Engram/.env.local --experimental-transform-types --no-warnings E:/Projects/Engram-task-search/scripts/library-counts.mts
```
