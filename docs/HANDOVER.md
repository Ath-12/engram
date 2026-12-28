# Engram handover · 28 December 2026

## Post-contest grouping experiment

[Draft #60](https://github.com/Ath-12/engram/pull/60) targets `next` from
`codex/sort-unsorted`. Both `next` and `main` pointed at the submitted
[79620dc](https://github.com/Ath-12/engram/commit/79620dc9d13f7afea9ffe1be80d4a5e8001a34b0)
when the draft opened. Keep `main` and `contest-submission` unchanged.
The [contest handover](https://github.com/Ath-12/engram/blob/contest-submission/docs/HANDOVER.md)
remains available at the tag. Nothing was merged or released.

[6935ac1](https://github.com/Ath-12/engram/commit/6935ac12ffc743766b3418e3aabad086c4511fa4)
adds the [experiment and preview](../workers/dream/README.md#preview-experimental-grouping).
Inbox fell from 504 to 204 on the synthetic holdout, but only 159 of 200
outliers stayed in Inbox. The minimum was 160. The normal dream worker
retains submitted grouping. The candidate is preview-only.

Lint, all 423 unit tests, local MiniLM checks and disposable Postgres
checks passed. See [CI for the draft](https://github.com/Ath-12/engram/pull/60/checks)
and [evidence](../evidence/EVIDENCE.md#2026-12-28--grouping-preview).
The private library and hosted database were outside scope. No private
result can be inferred from these synthetic counts.

## Exact next task

Review draft #60 against `next`. If further grouping work is requested,
first freeze a new independent synthetic holdout. Leave the scored one
closed. The owner can separately run `pnpm dream:preview` with the app
connection already in the environment to see six aggregate counts.
