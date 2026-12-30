# Engram handover · 30 December 2026

## Better repair

`claude/better-repair` starts at `origin/next` commit `c6af4d0`, the merge of [#63](https://github.com/Ath-12/engram/pull/63). The worktree is `E:\Projects\Engram-better-repair`. [Evidence](../evidence/EVIDENCE.md#2026-12-30--choosier-repair-and-clear-errors). The branch is pushed without a pull request, as Atharva asked. Nothing was run on Neon, the private library or a real provider.

Done:

- [The repair prompt](../packages/core/src/distil.ts) is now `distillation-repair-v2`. It asks only for claims worth searching for and applies to every repaired chunk. The import prompt is unchanged.
- [`pnpm notes:repair`](../README.md#recover-lost-notes) lists waiting files, largest first. `--run --source <id prefix>` repairs one of them.
- Repair uses only the first configured provider. A limit, even during the quote retry, leaves the chunk open for the next run.
- Import, correction and repair load the embedding model first and [name the kind of error](../packages/core/src/failure.ts) that stopped them.
- No migration was added. Existing notes never change.

## Private results from Atharva

The first repair of 5 real chunks added 15 notes. All were new and close to the source, but only about half were worth keeping. The agent did not see or verify these notes.

## Limits

- Tests only show that the new rules are sent. Whether the notes get better is not measured.
- A chunk gets one repair. The 5 chunks already repaired are finished and will not be asked again.
- If a run stops at a limit, the open chunk is asked again in full, which costs one more request.

## Exact next task

Atharva runs `pnpm notes:repair`, picks one file, repairs about 5 chunks with `--source` and compares the share of useful notes with the first run. If it is better, open a pull request into `next`. After the repairs, run `pnpm eval`.
