# Engram handover · 30 December 2026

## Missing notes

`claude/missing-notes` starts at `origin/next` commit `7b62704`. The worktree is `E:\Projects\Engram-notes`. [Draft PR for this branch](https://github.com/Ath-12/engram/pulls?q=is%3Apr+head%3Aclaude%2Fmissing-notes) · [evidence](../evidence/EVIDENCE.md#2026-12-30--missing-notes). Leave the original checkout, `main` and `contest-submission` alone. Not merged. Nothing was run on Neon, the private library or a real provider.

Done:

- [Quote matching](../packages/core/src/quote-match.ts) ignores only spaces, quote marks, hyphens and dashes, Unicode form and letter case. It saves the original text and byte range. Two matches are still ambiguous.
- Quotes that start or end inside a word or number now fail. The old matcher accepted them, so "able to" could be cut from "unable to".
- Notes dropped because of quotes get one more request inside the chunk's three attempts per provider. A failed retry keeps the accepted notes.
- `pnpm ingest` and `pnpm source:correct` print kept and dropped counts. The MCP result is unchanged because its schema forbids extra fields.
- `pnpm notes:lost` prints library totals. It needs [migration 0019](../db/migrations/0019_lost_note_counts.sql), a counts-only view for `engram_app`.
- `CLAUDE.md` imports `AGENTS.md`.

## Limits

Existing notes do not change. Old records save only a reason and position, so none can be repaired in place. [Recovery steps](../README.md#recover-lost-notes) replace one file version at a time and send the whole file to the provider again. The effect on the 6 of 13 private questions is unknown until affected files are imported again.

If every note in an answer fails, the existing whole-chunk retry still uses all three attempts, so no separate quote retry follows.

## Exact next task

Atharva reviews the draft. After it is merged into `next`, he applies `0019`, runs `pnpm notes:lost` and shares only the counts. Then decide whether to build a guided repair for the affected files.
