# Handover

## Date

2026-12-13

## Completed

- Main includes brain-scoped search, token proof and the stdio MCP tools (T09–T11), followed by source retirement and correction, dream snapshots, duplicate merges with lineage, and contradiction review (T12–T15). [Backlog](BACKLOG.md)
- Main includes migrations through `0014`. Atharva reported applying `0013` and `0014` to Neon. After one failed dream run, the next published 215 notes and two reruns were stable. The contradiction list was empty. [Real-library evidence](../evidence/EVIDENCE.md#2026-12-13--t15-real-library-contradictions-test)
- The documentation follow-up covers current database setup, a synthetic first run, and the T14 verification timeline.

## Branch state

- `codex/docs-fixes` starts from `df4a019` on `origin/main`, the merge of [PR #25](https://github.com/Ath-12/engram/pull/25). Base the next task on freshly fetched `origin/main`.
- Keep the real corpus under `E:\engram-data` and model files, caches, and Docker storage on E:. Use synthetic fixtures and fake providers in CI. Reserve the direct owner connection for migrations.

## Open items

- Set `sslmode=verify-full` in `DATABASE_URL` and `DATABASE_URL_DIRECT` to silence the `pg` SSL warning.
- Review the first real import for note granularity, retained qualifications, and useful citations. It produced 44 notes from 4,082 source tokens. [First real ingest](../evidence/EVIDENCE.md#2026-12-11--first-real-ingest)
- Distilled notes sometimes omit the named subject. Improve this in P26 to support search and conservative duplicate checks.
- Check whether distillation dropped the G21 claim or retrieval ranked it below the returned results.
- The recorded G21 miss remains unresolved. The [eval trace](EVAL-MISS.md) records its known aggregate context and follows a separate synthetic miss through retrieval.
- The 0.30 cutoff let one of the three empty queries return notes in the first real eval. In the second run, two returned notes.
- In the December 11 dogfood check, the top five results for the purpose of the two token baselines missed the answer. An unrelated note ranked third. Revisit with T16 clustering and P26 ranking work.

## Exact next task

**T16 · Named brains.** Cluster eligible notes with HDBSCAN, label brains through the TypeScript provider interface, and compute centroids. Verify two distinct topics, stable brain IDs, and a sparse library whose notes remain searchable in `Inbox`. [Signature backlog](BACKLOG.md#signature--due-december-21-2026)

### Earlier T09 handover

**P12 / T09 · Brain-scoped search.** Use the original P12 runbook prompt. Embed the query, choose an explicit brain or route by centroid, and rerank notes within it. Verify cold-email routing, explicit empty results, and each note's own similarity and route explanation. Report P4 cited phrase recall@5 from this build onward. [Core backlog](BACKLOG.md#core--due-december-14-2026)
