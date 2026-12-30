# Engram handover · 30 December 2026

## Repair lost notes

`claude/repair-notes` starts at `origin/next` commit `7aa68bf`, the merge of [#62](https://github.com/Ath-12/engram/pull/62). The worktree is `E:\Projects\Engram-notes`. [Evidence](../evidence/EVIDENCE.md#2026-12-30--repair-lost-notes). Leave the original checkout, `main` and `contest-submission` alone. Not merged. Nothing was run on Neon, the private library or a real provider.

Done:

- [`pnpm notes:repair`](../README.md#recover-lost-notes) checks by default. `--run --max-chunks <n>` repairs chunks of current sources that lost notes to quote matching or had no usable answer.
- [Repair](../packages/core/src/repair.ts) finds originals by content hash, sends the chunk with its saved notes, uses the normal import checks and only adds notes to Inbox.
- [Migration 0020](../db/migrations/0020_chunk_repairs.sql) records finished chunks. `engram_app` reads only the IDs of chunks left to repair. Other roles get nothing.
- Each chunk is claimed before the provider call and saved in one transaction. The save takes the same source lock as retirement.
- `pnpm notes:lost` shows repaired and remaining chunks beside the unchanged drop history.
- `pnpm ingest`, `pnpm source:correct` and repair name the provider problem, such as "Groq limit (429)".

## Private results from Atharva

`pnpm notes:lost` found 819 notes dropped as `quote_not_found` in 329 chunks, plus 6 chunks without a usable answer. One file imported again with the new matcher went from 82 to 99 notes.

## Limits

- A chunk gets one repair. The provider may not find every old note, and its wording can differ.
- Notes dropped for other reasons are not targeted. Changed or missing originals are skipped.
- A normal import can still finish a chunk with a fallback's unusable answer while the main provider is limited. Repair avoids this, but import behaviour is unchanged.

## Exact next task

Atharva reviews the draft PR. After it is merged into `next`, he applies `0020`, runs `pnpm notes:repair`, repairs a small batch and checks the new Inbox notes before continuing. Then he runs `pnpm eval`.
