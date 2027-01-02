# Engram handover · 2 January 2027

## Main brains: brains, sorting, map and search

`claude/main-brains` starts at `origin/next` commit `9611a93`, the merge of [#70](https://github.com/Ath-12/engram/pull/70). The worktree is `E:\Projects\Engram-main-brains`. The branch is pushed and has no pull request yet. [Evidence](../evidence/EVIDENCE.md#2027-01-02--main-brains). The agent ran nothing on Neon, the private library or an AI provider.

Done:

- **Main brains** in migration `0021`. The person writes them in a list file, and the dream role cannot read or change them.
- **Sorting through a file** with `pnpm brains`: `list`, `export`, `sort`, `undo`, `set` and `sample`. [Guide](../README.md#organise-notes-into-main-brains)
- **The map.** `list_brains` returns all main brains as one text, `get_brain` lists the files and projects of one, and `group` returns the notes of one file or project, 40 at a time. Atharva's 25 brains take 552 tokens with made-up counts.
- **Groups.** Hand-written notes are grouped by their label, so a project is one group.
- `search_memory`, `add_memory` and `submit_notes` accept `main_brain`. Searching everything stays the default. [Contract](adr/0003-mcp-contract.md)

The ranking, the embeddings, the dream and the dashboard are unchanged. The galaxy still shows the dream's brains.

## Current state

- Nothing is applied to the real library. Atharva's list is in `E:\engram-release\main-brains.txt`, outside Git.
- No real note has been sorted, so the sorting quality is unknown.

## Decisions

- [Decisions of 2 January](DECISIONS.md): a layer above the dream's brains, choices that are only added, and groups by label.
- The sorting passes if at least 45 of 50 random notes are in the right main brain. Unsorted is right only if the note fits no main brain or is an advert. Otherwise the list is improved and the notes are sorted again. This rule was set before any sorting.

## What the next features can build on

Nothing here was built. I checked that the design does not block them:

- **Save a project again, replacing its older notes.** A project is all hand-written notes with the same label key (`groupKey` in `packages/core/src/main-brains.ts`). `recordSourceRetirement` already works inside a caller's transaction. `storeManualRequest` opens its own, so it must first accept an open one. Then the new notes can be saved and the old ones retired in one step.
- **Check the dream's waiting pairs through a file.** The private folder, the parts of 40,000 tokens, short IDs, the check of answers and the undoable run can be reused. Pair decisions are now saved only inside a running dream, so they need their own way in.
- **Import images, PDF, Word and Excel files.** Main brains and groups use sources and labels, never file formats. Only the import needs new readers.

## Open questions

- Is the sorting good enough? The sample of 50 answers it.
- Does an AI use the map well in a real chat? No chat has used it yet.
- The optional demo check (`ENGRAM_DEMO_E2E=1`) is out of date, and CI does not run it. It expects the demo's dream to leave no pair unchecked, but 3 of its pairs wait for a later run. After that, a check of the phone zoom expects 1.4 and gets 1.3. Both also fail on `9611a93`.
- The worksheet from #65 has not been graded. It is in `E:\Projects\Engram\.cache\kept\source-reading-eval`.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that. In Git Bash one test of `packages/galaxy` fails, because Bash has its own `whoami`. Use PowerShell.

## Exact next task

Atharva applies migration `0021` and the list, and exports the notes. Claude sorts them, and Atharva applies the answers and grades the sample of 50. After that, the second pull request shows main brains in the galaxy: each main brain is one large cluster, its groups are the smaller ones, and Unsorted is the loose band.
