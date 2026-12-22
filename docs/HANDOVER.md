# Handover

## Date

2026-12-20

## Completed

- Core storage, ingest, embeddings, retrieval, token proof and the five stdio MCP tools are merged. Source retirement/correction, dream snapshots, duplicate lineage and contradiction handling are merged through [PR #30](https://github.com/Ath-12/engram/pull/30).
- Named brains and stable coordinates merged in [PR #31](https://github.com/Ath-12/engram/pull/31) and [PR #33](https://github.com/Ath-12/engram/pull/33). The committed schema runs through migration `0018`. Atharva reported applying the migrations to his library and a 215-point published layout. The named-brain screenshot counts 221 raw memberships, distinct from the 215 published searchable notes.
- The dashboard, interactive map and synthetic public demo are merged in [PR #34](https://github.com/Ath-12/engram/pull/34) through [PR #37](https://github.com/Ath-12/engram/pull/37). The demo is available at [engram.builtbyatharva.com](https://engram.builtbyatharva.com). Managed-host provisioning retains the documented large-object storage risk in the isolated synthetic demo.
- The scheduled synthetic dream merged in [PR #38](https://github.com/Ath-12/engram/pull/38). Both [manual run #1](https://github.com/Ath-12/engram/actions/runs/50137848914) and [scheduled run #2](https://github.com/Ath-12/engram/actions/runs/50187425653) succeeded.
- Map polish and the reduced/paused-motion rendering fix merged in [PR #39](https://github.com/Ath-12/engram/pull/39). The eight Build captures represent the implementation before the static-motion fix.
- [PR #40](https://github.com/Ath-12/engram/pull/40) replaced the fixed cosine shortlist with a score bound that retains possible hybrid winners. The synthetic v2 comparison improved cited phrase recall@5 from 50% to 66.67% over the three fixtures. Atharva reported unchanged private v2 results at the base and PR head with only 2/16 frozen files and 2/30 queries covered, 0.00% recall and 0/3 empty passes. Exact measured commit hashes were not recorded in the report. [Evaluation ledger](../eval/RESULTS.md)
- Release preparation and showcase README merged in [PR #41](https://github.com/Ath-12/engram/pull/41) and [PR #42](https://github.com/Ath-12/engram/pull/42), with final CI runs [#96](https://github.com/Ath-12/engram/actions/runs/50267291552) and [#98](https://github.com/Ath-12/engram/actions/runs/50291866054) passing. Release notes and maintainer publication commands are documented; as of December 20, no GitHub source release is published.

## Branch state

- Main at `9243f9c`, the merge of PR #42, is the base of `codex/evidence-reconcile`. This branch reconciles evidence references, historical trailer credits, reported evaluation outcomes and documentation. The draft reconciliation PR is tracked in the [Document entry](../evidence/EVIDENCE.md#2026-12-20--evidence-reconciliation).
- Keep originals outside Git under `E:\engram-data`, and model files, caches and Docker storage on E:. Use disposable PostgreSQL and fake providers for verification. The owner connection is reserved for migrations.

## Decisions and open items

- The [whole-project review](REVIEW-2026-12-12.md#resolution-status) records the resolution status through PR #35. S6 (Windows protocol/cold-start coverage) and S9 (failed-publication diagnostics) remain deferred. S11 subsequently gained signed-out synthetic demo/browser verification in PR #36 and release-preparation verification in PR #41; the separate pinned-model/Windows coverage remains a follow-up.
- Private P4 evaluation is incomplete. The legacy v1 measurements and the maintainer-reported partial v2 comparison are distinct. Retrieve the remaining frozen source coverage before interpreting a full-corpus v2 result. G21's real miss is still unexplained; the [synthetic miss trace](EVAL-MISS.md) demonstrates rank and shortlist behavior separately.
- Review the first real import for note granularity, retained qualifications, and useful citations (44 notes from 4,082 source tokens). Distillation sometimes omits the named subject. The dogfood retrieval for the purpose of the two token baselines missed the answer; automatic centroid routing can still choose the wrong brain.
- The private dashboard upload UI and full human-review controls remain deferred in the [Signature backlog](BACKLOG.md#signature--due-december-21-2026). CLI/MCP support file import and CLI supports lifecycle and contradiction operations. Stretch T23 and T24 remain unimplemented or unverified.
- Set `sslmode=verify-full` for the app and owner connections to address the recorded pg SSL warning. The maintainer owns the live configuration and private evaluation.

## Exact next task

**Evidence judgement follow-up (maintainer input).** Atharva will supply the personal-attribution revisions and missing judgements separately. Copy only the supplied judgement wording into the relevant entries when authorized. Review any real-library screenshot redaction separately before publication.

**P4 v2 evaluation (maintainer-owned).** Complete coverage of the frozen 16-file snapshot and run the documented v2 evaluation from an identified clean commit with stable library inputs. Record aggregate recall, coverage, empty passes and the measured SHA in `eval/RESULTS.md`; retain the README's full-library TODO until the measurement exists. The maintainer can then publish the source release using the [release commands](../README.md#release).
