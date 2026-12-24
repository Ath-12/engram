# Handover

## Date

2026-12-22

## Completed

- Core storage, ingest, embeddings, retrieval, token proof and the original stdio MCP tools are merged. Source retirement/correction, dream snapshots, duplicate lineage and contradiction handling are merged through [PR #30](https://github.com/Ath-12/engram/pull/30).
- Named brains and stable coordinates merged in [PR #31](https://github.com/Ath-12/engram/pull/31) and [PR #33](https://github.com/Ath-12/engram/pull/33). The committed schema runs through migration `0018`. Atharva reported applying the migrations to his library and a 215-point published layout. The named-brain screenshot counts 221 raw memberships, distinct from the 215 published searchable notes.
- The dashboard, interactive map and synthetic public demo are merged in [PR #34](https://github.com/Ath-12/engram/pull/34) through [PR #37](https://github.com/Ath-12/engram/pull/37). The demo is available at [engram.builtbyatharva.com](https://engram.builtbyatharva.com). Managed-host provisioning retains the documented large-object storage risk in the isolated synthetic demo.
- The scheduled synthetic dream merged in [PR #38](https://github.com/Ath-12/engram/pull/38). Both [manual run #1](https://github.com/Ath-12/engram/actions/runs/50137848914) and [scheduled run #2](https://github.com/Ath-12/engram/actions/runs/50187425653) succeeded.
- Map polish and the reduced/paused-motion rendering fix merged in [PR #39](https://github.com/Ath-12/engram/pull/39). The eight Build captures represent the implementation before the static-motion fix.
- [PR #40](https://github.com/Ath-12/engram/pull/40) replaced the fixed cosine shortlist with a score bound that retains possible hybrid winners. The synthetic v2 comparison improved cited phrase recall@5 from 50% to 66.67% over the three fixtures. Atharva reported unchanged private v2 results at the base and PR head with only 2/16 frozen files and 2/30 queries covered, 0.00% recall and 0/3 empty passes. Exact measured commit hashes were not recorded in the report. [Evaluation ledger](../eval/RESULTS.md)
- Release preparation and showcase README merged in [PR #41](https://github.com/Ath-12/engram/pull/41) and [PR #42](https://github.com/Ath-12/engram/pull/42), with final CI runs [#96](https://github.com/Ath-12/engram/actions/runs/50267291552) and [#98](https://github.com/Ath-12/engram/actions/runs/50291866054) passing. Release notes and maintainer publication commands are documented; as of December 20, no GitHub source release is published.
- Evidence reconciliation and the maintainer judgement/redaction follow-up merged in [PR #43](https://github.com/Ath-12/engram/pull/43) and [PR #44](https://github.com/Ath-12/engram/pull/44). Sixteen dictated judgements were added, and the T16 real-library judgement remains blank because the screenshot shows five topical names plus Inbox.

## Branch state

- Latest origin/main is `4b18874` (merge of PR #44). Release work used `E:\Projects\Engram-release-work` during the maintainer's ingest loop in the original checkout. No branch switch or file edit took place in the ingest checkout.
- [Draft PR #45](https://github.com/Ath-12/engram/pull/45) (dream partial failures and naming) passed [CI #105](https://github.com/Ath-12/engram/actions/runs/51124286855) at `5c61555`. Invalid output defers only its pair or label, an outage after a successful request publishes completed work, and whole-word labels retain privacy without rejecting Email for AI.
- [Draft PR #46](https://github.com/Ath-12/engram/pull/46) (expected-source hit@5 and private evaluation worksheet) passed [CI #106](https://github.com/Ath-12/engram/actions/runs/51125452001) at `af68806`. V2 and the golden set remain unchanged.
- The `codex/release-fixes` branch includes flagged-chunk CLI counts, dense galaxy glow scaling, standalone slash-word redaction, and a shared 120 valid-request inspector limit, plus Windows/Linux file-import and architecture documentation. Local lint, unit tests, offline web build and disposable storage including Chromium passed before the documentation-only commit. The 40-brain fixture measured 5.177% pure white before the change and 1.169% afterward, with 1.255% in the integrated browser check. The code commit head is `5b3caa1`.
- PR #45, PR #46 and the release-fixes branch are independent pending changes based on the same remote main. The maintainer owns review and merge.
- Keep originals outside Git under `E:\engram-data`, and model files, caches and Docker storage on E:. Use disposable PostgreSQL and fake providers for verification. The owner connection is reserved for migrations.

## Decisions and open items

- The [whole-project review](REVIEW-2026-12-12.md#resolution-status) records the resolution status through PR #35. S6 (Windows protocol/cold-start coverage) and S9 (failed-publication diagnostics) remain deferred. S11 subsequently gained signed-out synthetic demo/browser verification in PR #36 and release-preparation verification in PR #41; the separate pinned-model/Windows coverage remains a follow-up.
- Private P4 evaluation is incomplete. The legacy v1 measurements and the maintainer-reported partial v2 comparison are distinct. Complete coverage of the frozen sources before interpreting a full-corpus result. PR #46 adds expected-source hit@5 and the ignored private worksheet to check retrieved answers, while retaining the exact-phrase v2 measure. G21's real miss is still unexplained; the [synthetic miss trace](EVAL-MISS.md) demonstrates rank and shortlist behavior separately.
- Review the first real import for note granularity, retained qualifications, and useful citations (44 notes from 4,082 source tokens). Distillation sometimes omits the named subject. The dogfood retrieval for the purpose of the two token baselines missed the answer; automatic centroid routing can still choose the wrong brain.
- The private dashboard upload UI and full human-review controls remain deferred in the [Signature backlog](BACKLOG.md#signature--due-december-21-2026). CLI/MCP support file import and CLI supports lifecycle and contradiction operations. Stretch T23 and T24 remain unimplemented or unverified.
- Set `sslmode=verify-full` for the app and owner connections to address the recorded pg SSL warning. The maintainer owns the live configuration and private evaluation.

## Exact next task

**Release review (maintainer-owned).** Review and merge PR #45, PR #46 and `codex/release-fixes` in that order after checking hosted CI. Retain both evidence entries if their independent additions conflict.

**Full P4 evaluation (maintainer-owned).** After the ingest loop and release fixes, complete coverage of the frozen 16-file snapshot. Run the documented evaluation from an identified clean merged commit with stable library inputs, record aggregate v2 recall, expected-source hits, coverage, empty passes and the measured SHA in `eval/RESULTS.md`, and check answers in the ignored private worksheet. Retain the README's full-library TODO until the measurement exists. The maintainer can then publish the source release using the [release commands](../README.md#release).
