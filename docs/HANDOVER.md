# Handover
2026-12-13 · [Whole-project review through PR #24, findings and coverage](REVIEW-2026-12-12.md)

## Date

2026-12-11

## Completed

- P10 / T07 local TypeScript embeddings and P11 / T08 resumable ingest are merged into `main`. [P10 PR](https://github.com/Ath-12/engram/pull/15) · [P11 PR](https://github.com/Ath-12/engram/pull/16)
- Migration `0003` was applied to Neon.
- Atharva completed the first real ingest. Source `9e2dc791` produced 44 notes across 11 chunks from 4,082 original tokens. The import reported 20 provider calls, including one skipped Ollama warm-up, eleven successful Groq responses, and eight automatically retried Groq rate limits. [Evidence](../evidence/EVIDENCE.md#2026-12-11--first-real-ingest)
- The P11 close-out gives common import input errors specific diagnostics and accepts a successful HTTP response as sufficient for local-provider warm-up.

## Branch state

- The P11 close-out is on `codex/p11-closeout`, based on `origin/main` after PR #16. Base the next task on freshly fetched `origin/main`.
- Keep the real corpus under `E:\engram-data` and model files, caches, and Docker storage on E:. Use synthetic fixtures and fake providers in CI. Reserve the direct owner connection for migrations.

## Open items

- Set `sslmode=verify-full` in `DATABASE_URL` and `DATABASE_URL_DIRECT` to silence the `pg` SSL warning.
- Once search works in T09, check the quality and granularity of the first real import. Review whether 44 notes from 4,082 tokens are too fine-grained and whether the notes retain qualifications and useful citations.
- Distilled notes sometimes omit the named subject.
- Distilled notes often omit their subject ('the video', 'the curriculum'); merges and search quality depend on it; fix in distillation (P26).
- Check whether distillation dropped the G21 claim or retrieval ranked it below the returned results.
- The 0.30 cutoff let one of the three empty queries return notes in the first real eval. In the second run, two returned notes.
- Dogfood search (Dec 11): the top five notes for 'why do we use two token baselines?' did not explain the answer and one unrelated transcript note ranked third, because all notes sit in Inbox; revisit ranking and cutoffs in P26 and clustering in P16-P17.

## Exact next task

**P12 / T09 · Brain-scoped search.** Use the original P12 runbook prompt. Embed the query, choose an explicit brain or route by centroid, and rerank notes within it. Verify cold-email routing, explicit empty results, and each note's own similarity and route explanation. Report P4 recall@5 from this build onward. [Core backlog](BACKLOG.md#core--due-december-14-2026)
