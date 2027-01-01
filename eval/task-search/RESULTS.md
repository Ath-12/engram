# One search or several needs: results

Run once on 1 January 2027, with commit `373d0da`. The [rules](README.md) and the expected files were committed in `7059542` before any search ran.

**One `needs` call covered 29 of 31 needs. One search with the whole task covered 22.** It gained 8 and lost 1, so it passed the mark: at least 6 more in total and at most 1 lost. `needs` is now the recommended way to search for a task.

**This test is not blind.** Claude wrote the tasks and the needs, had seen the file names, and had seen a few notes while measuring reply sizes. It is also small, and the files are public or made up. A need counts as covered when a note comes from a right file, even if that note does not hold the answer.

## Twelve tasks

| Task | Needs | One search | `needs` |
| ---- | ----- | ---------- | ------- |
| K01  | 3     | 3          | 3       |
| K02  | 3     | 3          | 2       |
| K03  | 2     | 2          | 2       |
| K04  | 2     | 2          | 2       |
| K05  | 3     | 1          | 2       |
| K06  | 2     | 1          | 2       |
| K07  | 3     | 2          | 3       |
| K08  | 3     | 3          | 3       |
| K09  | 3     | 3          | 3       |
| K10  | 2     | 0          | 2       |
| K11  | 2     | 0          | 2       |
| K12  | 3     | 2          | 3       |
| All  | 31    | 22         | 29      |

- **Lost (K02, need 3):** "What insurance do we have for the bikes?" got three places, and none went to a file that states the cover.
- **Missed by both (K05, need 3):** the file about selling to customer experience teams did not rank high enough in either search.
- Both misses still returned notes. This is why the tool and the skill tell the agent to check whether the notes really answer each need.
- A `needs` reply cost 483 tokens on average, against 413 for the single search. It names each need, marks each note and finds different notes.

## Tokens per reply

The 120 saved questions of [`eval/source-reading`](../source-reading/README.md), 10 notes each. Every count is the whole reply in `o200k_base`.

| Reply                          | Mean  | Most |
| ------------------------------ | ----- | ---- |
| `full: true`                   | 2,306 | n/a  |
| Compact JSON from #66          | 758   | 918  |
| **Text, with 8-character IDs** | 433   | 540  |

- The target was 450 on average, so it is met. 64 of the 120 replies are at or under 450.
- The note text alone is 244 tokens.
- These notes have one source and no contradictions. Each extra source or contradiction adds a line.
- The tool itself costs more in every chat: 309 tokens for the description and input schema, against 156 before. Its output schema of 2,181 tokens is gone. Not every app gives that schema to the model.

## Repeat it

Build the files with `source-reading/build.ts` first.

```powershell
node --experimental-transform-types eval/task-search/run.ts tokens
```

`tasks` instead of `tokens` repeats the comparison and writes [`results.json`](results.json).
