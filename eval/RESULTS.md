# Local retrieval evaluation

## Per-build evaluation

The build and merge commits identify the changes. A measured commit is listed only when the record ties an evaluation to it. Synthetic results describe their own fixtures.

| PR or change | Merge commit | Private P4 status | Recorded synthetic result |
| --- | --- | --- | --- |
| #20 · MCP | `1ea979b` | No run recorded | Storage passed. No evaluation measurement recorded in the MCP evidence. |
| #22 · Retirement | `ba9a584` | Not run. Disposable fixtures only. | Build `e2694da`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #23 · Dream runner | `1ed9989` | Not run. Disposable fixtures only. | Build `5b83cee`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #24 · Duplicate merges | `4f8c2bb` | Not run for the build check. Disposable fixtures only. | Build `52180ae`, v1, one mapped source, 1/3 queries covered, 50% cited phrase recall@5, empty cases 1/1. |
| #25 · Contradictions | `df4a019` | No run recorded | Storage passed. No evaluation measurement recorded in the contradiction evidence. |
| Eval honesty · this commit | Pending | Not run. Disposable fixtures only. | V2 with 6/6 sources mapped, 2/3 queries covered, 50% cited phrase recall@5, 50% covered, empty cases 1/1. [Miss trace](../docs/EVAL-MISS.md) |

## Private P4 aggregates

The all-30 average also scores the three empty cases. Covered cited phrase recall@5 includes every expected claim of each query with an expected source in scope. T12 excludes retired versions from that scope. Legacy v1 dropped unit symbols and could credit explicitly negated phrases. V2 preserves unit symbols and checks negation. See [metric definitions](README.md).

| Date (UTC) | Measured commit | Scorer | Frozen files in scope | Queries covered | Cited phrase recall@5 | Empty passes | All-30 average | Covered cited phrase recall@5 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-11 | `1aedbbcaae8f4bd0c99ea5a9b1dc82ec27e39101` | legacy v1 | 2/16 | 2/30 | 0.00% | 1/3 | 3.33% | 0.00% |
| 2026-12-11 | `520116861bc39a5a22c09836d0d5cb8789ff9512` | legacy v1 | 2/16 | 2/30 | 0.00% | 1/3 | 3.33% | 0.00% |
