# Synthetic search comparison

Freeze the fixture before changing search. Run from the root with the pinned model already cached in MODEL_CACHE_DIR and `node --experimental-transform-types eval/search-quality.ts tune`. Use `holdout` only after locking the policy. All 285 notes compete on each query. The first ten organizations supply 50 tuning questions, the final five supply 25 held-out questions. Each group includes an undocumented question. An expected source is the fictional policy containing the answer. A hit means any of five results cites it. An empty response to an answerable question counts as a rejection.

On e1816c7 search, tuning found 40/40 sources, answered 0/10 unknowns with silence and rejected 0/40 answers. Mean warm time was 3.17 ms including local query embedding, in-memory exact cosine and ranking. This excludes PostgreSQL, networking, citations and logging. Full scoring above 0.30 gives the same hybrid winners as the SQL upper bound apart from possible vector rounding. Prefer a gain in empty responses without losing source hits or increasing false rejections. Keep existing search on a tie.
## Decision at baseline commit 0de8916

Keep production search unchanged. All alternatives ran on tuning only. The high baseline hit rate makes this a weak test of improvements to recall.

| Policy | Hit /40 | Correctly empty /10 | False rejects /40 | Repeated slots | Mean ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current 0.85 cosine + 0.15 exact coverage | 40 | 0 | 0 | 57 | 2.95 |
| Cosine floor 0.40 | 40 | 0 | 0 | 49 | 2.85 |
| 0.50 | 35 | 1 | 5 | 38 | 2.82 |
| 0.60 | 28 | 3 | 11 | 11 | 2.80 |
| 0.70 | 17 | 9 | 23 | 0 | 2.80 |
| Require first over second by 0.01 | 37 | 4 | 3 | 47 | 2.92 |
| 0.03 | 36 | 6 | 4 | 42 | 2.91 |
| 0.05 | 34 | 6 | 6 | 38 | 2.89 |
| More stop words, suffix stripping and 35% coverage | 39 | 0 | 0 | 55 | 2.96 |
| Reciprocal rank fusion of cosine and that lexical order | 39 | 0 | 0 | 56 | 2.98 |
| Skip notes sharing ≥70% of combined terms | 40 | 0 | 0 | 0 | 2.98 |

Repeated slots count extra hits from the same synthetic policy. Removing them can hide changed qualifications and would require revisiting SQL pruning to refill the list. Rank fusion sums inverse ranks offset by 60, with zero lexical contribution for zero overlap. This in-memory comparison uses no PostgreSQL full-text index. Timings share each query's embedding and cosine pass. Small differences are noise.

The single held-out run of the unchanged policy serves as both before and after. It found **18/20** sources, correctly returned empty for **0/5**, rejected **0/20**, repeated 30 slots and took **3.74 ms** per query. Similar topic words do not establish that a note answers the question. Do not extrapolate these rates to a private library.
