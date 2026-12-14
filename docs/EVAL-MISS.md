# Evaluation miss trace

The disposable Postgres fixture in [the storage checks](../scripts/storage/search-checks.mts) ran the production ingest and search paths with synthetic embeddings and a fake distillation provider. The trace records only fixture identifiers and observations.

| Stage | Observation |
| --- | --- |
| Source | `trace-A` was published. The accepted citation points to UTF-8 byte range `[12, 33)` in the synthetic source. The test compared the cited bytes with the distilled note. |
| Distillation | One distilled note retained the expected phrase. Its citation passed the source check. |
| Brain | Automatic centroid routing selected `Synthetic eval trace`, the brain containing the eligible note. |
| Shortlist | The note was sixth of six eligible candidates above the cosine cutoff. With `k = 5`, the shortlist can hold up to 20 candidates. |
| Rank | The note was outside the returned top five. At `k = 6`, the same five notes stayed ahead of it and the cited note appeared at rank 6 with its opposing claim attached. |

The observed miss occurred at the returned-rank cutoff. Six of six fixture sources were mapped and two of three queries were covered. The fixture credited the opposing claim on its own query and returned no results on the no-answer query. Overall and covered cited phrase recall@5 were both 50%, with one of one empty checks passing.

## Existing private aggregate

G21 was recorded as a miss. The published legacy runs each covered 2 of 16 frozen files and 2 of 30 queries, with 0% covered cited phrase recall@5 and one of three empty checks passing. The record does not establish whether the G21 claim survived distillation or show its routed brain, shortlist position, or final rank. [Recorded aggregates](../eval/RESULTS.md) · [Handover](HANDOVER.md)
