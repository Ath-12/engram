# Engram handover · 28 December 2026

## Source-aware grouping

[Draft PR #60](https://github.com/Ath-12/engram/pull/60) goes from `codex/sort-unsorted` to `next`.
The worktree is `E:\Projects\Engram-sort-unsorted`. Keep `main` and
`contest-submission` at [79620dc](https://github.com/Ath-12/engram/commit/79620dc9d13f7afea9ffe1be80d4a5e8001a34b0).
The post-contest branch `next` was created at that commit. No merge, release
or schema change. [CI on the draft](https://github.com/Ath-12/engram/pull/60/checks).

The original [preview](https://github.com/Ath-12/engram/commit/6935ac12ffc743766b3418e3aabad086c4511fa4)
missed the outlier gate. The owner reported that preview still left 2,028
notes in Inbox. Their judgement is in the [earlier entry](../evidence/EVIDENCE.md#2026-12-28--grouping-preview).

[0158153](https://github.com/Ath-12/engram/commit/0158153a7217dd625c548cdf90ea0480f1eeb1ed)
froze the new fixtures, scorer, gates and source method. The one new
holdout passed every gate. [2eaf1be](https://github.com/Ath-12/engram/commit/2eaf1be79b520efa27b9958d08c54233790db236)
connects grouping to both preview and normal dream. See the [results](../workers/dream/README.md#source-grouping-evaluation)
and [evidence](../evidence/EVIDENCE.md#2026-12-28--source-aware-grouping).
Lint, 437 unit tests, the cached embedding test and storage checks passed.

## Limits and exact next task

The method is deterministic with the same inputs. Prior assignments are
inputs too. Supplying the first result as history changed 237 assignments
on tuning. The smaller 72-note Postgres fixture kept its IDs and names
across two full dream runs. The new method has no private evaluation.
Both scored holdouts stay closed.

Owner review only, from the feature worktree with the app connection
already in the environment. Run `pnpm dream:preview`, then
`pnpm dream:preview --sample` in a private terminal. Review whether recovered
groups change subject or collect strays. Keep excerpts private.
Normal dream can publish changes and use the configured provider.
Do not run it on the private library as part of synthetic verification.
