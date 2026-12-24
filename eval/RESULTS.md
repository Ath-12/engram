# Local retrieval evaluation

## Per-build evaluation

The build and merge commits identify the changes. A measured commit is listed only when the record ties an evaluation to it. Synthetic results describe their own fixtures. Expected-source hit@5 was not measured for these earlier builds.

| PR or change | Merge commit | Private P4 status | Recorded synthetic result |
| --- | --- | --- | --- |
| #20 · MCP | `1ea979b` | No run recorded | Storage passed. No evaluation measurement recorded in the MCP evidence. |
| #22 · Retirement | `ba9a584` | Not run. Disposable fixtures only. | Build `e2694da`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #23 · Dream runner | `1ed9989` | Not run. Disposable fixtures only. | Build `5b83cee`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #24 · Duplicate merges | `4f8c2bb` | Not run for the build check. Disposable fixtures only. | Build `52180ae`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #25 · Contradictions | `df4a019` | No run recorded | Storage passed. No evaluation measurement recorded in the contradiction evidence. |
| #29 · Eval honesty | `f10b0cb` | Not run. Disposable fixtures only. | V2 with 6/6 sources mapped, 2/3 queries covered, 50% cited phrase recall@5, 50% covered, empty cases 1/1. [Miss trace](../docs/EVAL-MISS.md) |
| #40 · Hybrid candidate selection | `15919b7` | Maintainer-reported partial v2 comparison (below). | Synthetic v2 comparison across three fixtures covered 5/9 queries. Recall@5 improved from 50% to 66.67%, covered recall from 60% to 80%, MRR from 0.50 to 0.67, and empty passes remained 3/3. [Synthetic comparison](../docs/EVAL-MISS.md#synthetic-v2-comparison) |

## Maintainer-reported partial v2 comparison

On December 18, Atharva reported two back-to-back runs with unchanged library inputs, one on the base and one on the PR head. The exact measured commit hashes and covered-query recall were not separately recorded. These results cover only two frozen files and cannot establish improvement across the full corpus. [PR #40](https://github.com/Ath-12/engram/pull/40) · [Evidence](../evidence/EVIDENCE.md#2026-12-18--hybrid-candidate-selection)

| Report date | Comparison position | Scorer | Frozen files in scope | Queries covered | Cited phrase recall@5 | Empty passes | Expected-source hit@5 | Covered expected-source hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-18 | Base (exact measured SHA unrecorded) | v2 | 2/16 | 2/30 | 0.00% | 0/3 | not measured | not measured |
| 2026-12-18 | PR head (exact measured SHA unrecorded) | v2 | 2/16 | 2/30 | 0.00% | 0/3 | not measured | not measured |

The earlier v1 aggregates below remain historical measurements under a different scorer. The full frozen-corpus v2 evaluation remains a maintainer TODO.

## Private P4 aggregates

The all-30 average also scores the three empty cases. Covered cited phrase recall@5 includes every expected claim of each query with an expected source in scope. T12 excludes retired versions from that scope. Legacy v1 dropped unit symbols and could credit explicitly negated phrases. V2 preserves unit symbols and checks negation. Expected-source hit@5 is the share of answerable queries with at least one accepted source in the top five, reported for all answerable queries and for covered queries. It measures source retrieval, and factual accuracy requires a separate answer check. Older rows retain their recorded values. See [metric definitions](README.md).

| Date (UTC) | Measured commit | Scorer | Frozen files in scope | Queries covered | Cited phrase recall@5 | Empty passes | All-30 average | Covered cited phrase recall@5 | Expected-source hit@5 | Covered expected-source hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-11 | `1aedbbcaae8f4bd0c99ea5a9b1dc82ec27e39101` | legacy v1 | 2/16 | 2/30 | 0.00% | 1/3 | 3.33% | 0.00% | not measured | not measured |
| 2026-12-11 | `520116861bc39a5a22c09836d0d5cb8789ff9512` | legacy v1 | 2/16 | 2/30 | 0.00% | 1/3 | 3.33% | 0.00% | not measured | not measured |
| 2026-12-23 | `891c7b4d583061f9cfdd629b5d9a447aa12a4346` | v2 | 12/16 | 21/30 | 0.00% | 2/3 | 6.67% | 0.00% | 44.44% | 57.14% |
| 2026-12-23 | `891c7b4d583061f9cfdd629b5d9a447aa12a4346` | v2 | 12/16 | 21/30 | 0.00% | 0/3 | 0.00% | 0.00% | 37.04% | 47.62% |
| 2026-12-24 | `e54cc1d15c74c1c4d4460bacda57a4777c2fea46` | v2 | 12/16 | 21/30 | 0.00% | 0/3 | 0.00% | 0.00% | 37.04% | 47.62% |
| 2026-12-24 | `3dad6c36cbef8bc12ece2f4fc92767be1a3f1e35` | v2 | 14/16 | 22/30 | 0.00% | 0/3 | 0.00% | 0.00% | 37.04% | 45.45% |
| 2026-12-24 | `3dad6c36cbef8bc12ece2f4fc92767be1a3f1e35` | v2 | 14/16 | 22/30 | 0.00% | 0/3 | 0.00% | 0.00% | 37.04% | 45.45% |
| 2026-12-24 | `f4030c7defab54591a899b09bf28142419c199b3` | v2 | 14/16 | 22/30 | 0.00% | 0/3 | 0.00% | 0.00% | 51.85% | 63.64% |
