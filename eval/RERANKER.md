# Offline cross-encoder trial

Freeze ten tuning domains and ten unseen domains before experimenting. Each has three current policies and two questions with missing information. Only a current source counts. The first three questions in each row identify their respective source. The last two require silence. 585 notes include 240 obsolete near copies and 285 background notes. Use casual queries, typos and paraphrases with topic wording often confined to a source title.

Use Node 22.17 with MODEL_CACHE_DIR set to the populated local cache. Run `node --experimental-transform-types eval/reranker-trial.ts tune`. Tune the top-score cutoff to get the most correct empty results among policies retaining all baseline hits with at most one rejected answer. Break ties by more hits, fewer false rejections and then lower threshold. Freeze the cutoff before running holdout once.

Accept only with at least the baseline number of correct sources in five, at most 1/30 rejected answers, at least 10/20 correctly empty and under 1000 ms mean added CPU time per query. Report cold startup separately. Timing covers in-memory scoring and local inference.

Baseline tuning found 22/30, rejected 0/30, returned empty for 0/20 and averaged 3.04 ms. The baseline uses current cosine eligibility and production hybrid scoring. Both policies will share candidates from the top 30.
