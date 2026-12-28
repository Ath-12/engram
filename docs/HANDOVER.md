# Engram handover · 28 December 2026

## Contest branch

[Draft #59](https://github.com/Ath-12/engram/pull/59) is on `codex/demo-content`, stacked on [#58](https://github.com/Ath-12/engram/pull/58) at [a496327](https://github.com/Ath-12/engram/commit/a496327f848389b35b99d17e65a9ef41f373bafc). The base already includes the changes from [#55](https://github.com/Ath-12/engram/pull/55), [#56](https://github.com/Ath-12/engram/pull/56) and [#57](https://github.com/Ath-12/engram/pull/57). See [current checks](https://github.com/Ath-12/engram/pull/59/checks) for the latest head. Nothing was merged, tagged, released or deployed for this submission. npm still serves `engram-galaxy@0.1.0`.

- [890474b](https://github.com/Ath-12/engram/commit/890474b1df874b4f2c2cf62ae75a78abf456c80f) adds the map controls, WebGL fallback and Search cards. Hidden names and Library preferences stay in the browser. Full view temporarily hides all panels and names. Hover can reveal a name.
- [a11de39](https://github.com/Ath-12/engram/commit/a11de399746e2d9f031aeb5d289ff4bafa1b512f) fixes Escape while the controls are faded. [0a70f22](https://github.com/Ath-12/engram/commit/0a70f22cc223a222113fd45de4547c5edff68143) replaces the [GIF](assets/demo.gif) and [screenshot](../evidence/screenshots/2026-12-28_galaxy-1920x1080.png).
- [be58150](https://github.com/Ath-12/engram/commit/be58150f5a2ad4d87a88e68e669a8eb452e455ea) corrects the existing dashboard test after [CI](https://github.com/Ath-12/engram/actions/runs/52207280952) matched the filter and query together.
- [Evidence](../evidence/EVIDENCE.md) records the branch history and the [failed reranker](https://github.com/Ath-12/engram/blob/a50273ad33eb4ed9e6367cf484a64e0b41bdec47/eval/RERANKER.md). Production ranking stays unchanged. The last reported real evaluation still found the expected source in 14/22 covered questions and returned notes for all three unanswered questions. No private evaluation was repeated.

## Verification and limits

Lint, 32 web tests, the existing dense pointer check and the [new Chromium checks](../apps/web/checks/contest.mts) passed locally. At 1440×900 and 390×844, each with 12 and 88 synthetic groups, the checks used real mouse, keyboard and touch events. All 30 map exits released their WebGL contexts. To repeat the UI checks, start `node --experimental-strip-types apps/web/checks/stress-site.mts` and run `node --experimental-strip-types apps/web/checks/contest.mts` from a second shell with the E: cache settings in AGENTS.md.

The local recording used 24 fictional files and 193 notes with synthetic positions, embeddings generated locally with the cached MiniLM model and in-memory ranking. The hosted demo was left alone. This work used no private configuration, real library, Neon, LLM provider or local schema changes.

## Exact next task

Atharva should review the [walkthrough](../README.md), test Full view with the pointer away from the stars, then press Esc and try a sample search. Send separate judgements for #59 and the contest work. Leave those entries blank until then. Further development from 30 December belongs on a separate branch.
