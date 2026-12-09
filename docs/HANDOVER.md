# Handover

## Date

2026-12-09

## Completed

- P9 / T06 implements distillation through T05. Notes carry a prompt revision and a unique source quote with exact UTF-8 byte offsets and the stored chunk timestamp when available. Mixed responses keep valid notes and flag each dropped entry. [Build commit](https://github.com/Ath-12/engram/commit/2d4d5e5e8d67da4ab27b25211b877e3094313ef1)
- The local synthetic smoke returned two cited notes from Groq, including the first-time outreach condition. A simulated timeout verified the Ollama warm-up hint. Local lint and tests passed with 123 Vitest tests and one pytest test. Hosted CI passed on the final PR head. [CI](https://github.com/Ath-12/engram/actions/runs/48227222638)
- Atharva's judgement and screenshot are in the evidence log and PR. [Judgement commit](https://github.com/Ath-12/engram/commit/f7124cae9d8a3acce4045d0b6eb0b4b97db3ba6c) · [Screenshot commit](https://github.com/Ath-12/engram/commit/b4b1ad06905c18fe51a3edc7dcbf5d945f978463) · [P9 evidence](../evidence/EVIDENCE.md#2026-12-09--distil-notes-with-citations)

## Branch state

- GitHub main is at b413332, the P9 merge. The local main ref still lags. Base new work on freshly fetched origin/main. [Merge commit](https://github.com/Ath-12/engram/commit/b4133322c1092ff5175eb634b0ae6c3473e25a36)
- codex/engram-distillation is merged through PR #13. The closeout branch is codex/handover-P9, based on b413332. GitHub showed no other open pull requests at closeout. [P9 PR](https://github.com/Ath-12/engram/pull/13)

## Decisions

- Keep valid notes in mixed responses and flag each rejected entry. Use the provider retry budget for malformed or all-invalid output. A valid empty array completes the chunk.
- Match supporting quotes using whitespace normalization alone. Keep the original excerpt and compute its byte span from the trusted chunk offset. Use the stored chunk timestamp range and carry the prompt revision on each note.
- Run the smoke command manually against the fixed synthetic transcript, honoring the configured provider chain and local-only mode. [Decision log](DECISIONS.md)

## Open questions and risks

- Distillation quality on real calls is unknown. T08 should verify qualification retention and citation usefulness on representative private material locally.
- T08 still needs to connect the stages, persist the notes and review flags, and verify that resumable imports handle provider outages and partial validation correctly.

## Warnings for the next session

- Ollama's P8 cold start took about 115 seconds against a 60-second attempt deadline. Warm the configured local model before long imports.
- Keep the real corpus under E:\engram-data, outside the repository. Keep models and caches on E:. Use synthetic fixtures and fake providers in automated tests. Reserve the direct database owner connection for migrations.

## Exact next task

**P10 / T07 · Local TypeScript embeddings.** Use the original P10 runbook prompt. Pin all-MiniLM-L6-v2 and its revision, produce normalized 384-dimensional vectors in TypeScript, and enforce the 256-word-piece input limit, including special tokens. Test the 256/257 boundary and preservation of a qualifier during the one allowed re-distillation. This is the remaining prerequisite before T08 connects the ingest pipeline. [T07 acceptance in the Core backlog](BACKLOG.md#core--due-december-14-2026)
