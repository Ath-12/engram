# Engram handover · 29 December 2026

## Contents search

Keep current whole-library search. [Results and examples](../eval/contents/RESULTS.md) · [draft PR for this branch](https://github.com/Ath-12/engram/pulls?q=is%3Apr+head%3Acodex%2Fcontents-search) · [evidence](../evidence/EVIDENCE.md#2026-12-29--contents-search)

`codex/contents-search` starts at `origin/next` commit `c80f26c`, which already includes #60. The separate worktree is `E:\Projects\Engram-contents`. Only the experiment and records changed. No merge, deployment, migration or production changes. Leave the original checkout, main and contest submission alone.

Both synthetic libraries, ranking and marks were frozen at `a15c215`. Independent blind picks were committed at `a6fc8ba` and `b8c5155`. E was selected on tuning at `1f28593`. The [single holdout result](https://github.com/Ath-12/engram/commit/3ec070b5d6efd82b7057c334225cbf29990c8459) was 28/45 against 26/45. E lost no correct answers, tied at 2/15 correct empty responses and cost 2,739.5 mean tokens. Its two gains both had explicit clues and fell short of four.

Lint and 441 local tests passed. The local suite excluded `eval/search-fixture.test.ts` to keep its older holdout closed. The standard PR workflow runs the full suite. No private evaluation. Agent selection time is outside the retrieval timings.

## Next task

Review the draft and record Atharva's judgement when supplied. Keep the holdout closed and use fresh data for any future search experiment. The private grouping preview from #60 remains a separate owner task. No open production decision from this trial.
