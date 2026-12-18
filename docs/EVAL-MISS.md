# Evaluation miss trace

The disposable Postgres fixture in [the storage checks](../scripts/storage/search-checks.mts) ran the production ingest and search paths with synthetic embeddings and a fake distillation provider. The trace records only fixture identifiers and observations.

| Stage | Observation |
| --- | --- |
| Source | `trace-A` was published. The accepted citation points to UTF-8 byte range `[12, 33)` in the synthetic source. The test compared the cited bytes with the distilled note. |
| Distillation | One distilled note retained the expected phrase. Its citation passed the source check. |
| Brain | Automatic centroid routing selected `Synthetic eval trace`, the brain containing the eligible note. |
| Candidate selection | The note was sixth of six above the cosine cutoff. The original `4 × k` window admitted it. With score bounds at `k = 5`, the note's best possible score is 0.83, below the 0.85 guaranteed by each of the other five notes. At `k = 6` all six qualify. |
| Rank | The note was outside the returned top five. At `k = 6`, the same five notes stayed ahead of it and the cited note appeared at rank 6 with its opposing claim attached. |

The observed miss occurred at the returned-rank cutoff. Six of six fixture sources were mapped and two of three queries were covered. The fixture credited the opposing claim on its own query and returned no results on the no-answer query. Overall and covered cited phrase recall@5 remained at 50%, with one of one empty checks passing.

## Separate candidate selection regression

The maintenance fixture puts a fully matching note at cosine rank 21. Its hybrid score is 0.9575, ahead of twenty notes at 0.85. The old 20-note window missed it. Score bounds admit it at rank 1 and exclude a weaker full keyword match scoring 0.745. The filter replacement query still returns its cited answer first, and the empty query still returns nothing. With two covered queries and one empty case, cited phrase recall@5 rose from 50% to 100%. These synthetic vectors isolate the shortlist error. They cannot predict a private-library gain.

## Synthetic v2 comparison

The same three fixtures ran against search from `24721d1` and the score-bound implementation. Each has two answerable queries and one empty case. Each credited answer ranked first, so mean reciprocal rank equals recall expressed as a fraction. The combined row weights queries equally.

| Fixture | Covered | Cited phrase recall@5 | Covered recall@5 | MRR | Empty passes |
| --- | --- | --- | --- | --- | --- |
| Cold email | 1/3 | 50% → 50% | 100% → 100% | 0.50 → 0.50 | 1/1 → 1/1 |
| Warranty | 2/3 | 50% → 50% | 50% → 50% | 0.50 → 0.50 | 1/1 → 1/1 |
| Maintenance | 2/3 | 50% → 100% | 50% → 100% | 0.50 → 1.00 | 1/1 → 1/1 |
| Combined | 5/9 | 50% → 66.67% | 60% → 80% | 0.50 → 0.67 | 3/3 → 3/3 |

All five covered queries routed to the expected brain in both runs. A separate control adds a competing brain with a stronger centroid and demonstrates that automatic routing can still miss the answer. Selecting the maintenance brain explicitly recovers it.

## Existing private aggregate

G21 was recorded as a miss. The published legacy runs each covered 2 of 16 frozen files and 2 of 30 queries, with 0% covered cited phrase recall@5 and one of three empty checks passing. The record does not establish whether the G21 claim survived distillation or show its routed brain, shortlist position, or final rank. [Recorded aggregates](../eval/RESULTS.md) · [Handover](HANDOVER.md)
