# Offline cross-encoder trial

Freeze ten tuning domains and ten unseen domains before experimenting. Each has three current policies and two questions with missing information. Only a current source counts. The first three questions in each row identify their respective source. The last two require silence. 585 notes include 240 obsolete near copies and 285 background notes. Use casual queries, typos and paraphrases with topic wording often confined to a source title.

Use Node 22.17 with MODEL_CACHE_DIR set to the populated local cache. Run `node --experimental-transform-types eval/reranker-trial.ts tune`. Tune the top-score cutoff to get the most correct empty results among policies retaining all baseline hits with at most one rejected answer. Break ties by more hits, fewer false rejections and then lower threshold. Freeze the cutoff before running holdout once.

Accept only with at least the baseline number of correct sources in five, at most 1/30 rejected answers, at least 10/20 correctly empty and under 1000 ms mean added CPU time per query. Report cold startup separately. Timing covers in-memory scoring and local inference.

Baseline tuning found 22/30, rejected 0/30, returned empty for 0/20 and averaged 3.04 ms. The baseline uses current cosine eligibility and production hybrid scoring. Both policies will share candidates from the top 30.
## Frozen comparison

Baseline commit `cd4dd3bc70edd4f7b4411ede7b59fbb1664f889a`. Run the instructions above at that commit to reproduce baseline alone. At the results commit the same commands compare both policies. Place config.json, tokenizer.json, tokenizer_config.json and onnx/model_quantized.onnx under MODEL_CACHE_DIR/Xenova/ms-marco-MiniLM-L-6-v2/a09144355adeed5f58c8ed011d209bf8ee5a1fec. The script disables remote fetches. The quantized ONNX file is 23,143,499 bytes with SHA-256 `e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe`.

The [Xenova conversion](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/blob/a09144355adeed5f58c8ed011d209bf8ee5a1fec/README.md) identifies [the Apache-2.0 upstream model](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2). The conversion card omits a separate license field. The trial loads local files using Transformers.js 3.8.1 and four CPU threads.

Rank by raw relevance score and keep scores at or above the threshold. Without abstention the model found 29/30 tuning sources and left 0/20 unknowns empty. The tuning rule selected -10.439809799194336. Holdout ran once using that value.

| Split and policy | Correct source in five | Wrongly empty | Correctly empty | Mean ms |
| --- | ---: | ---: | ---: | ---: |
| Tune current | 22/30 | 0/30 | 0/20 | 4.20 |
| Tune reranked | 27/30 | 0/30 | 1/20 | 48.12 |
| Holdout current | 27/30 | 1/30 | 0/20 | 3.24 |
| Holdout reranked | 23/30 | 4/30 | 0/20 | 38.21 |

Reject. Three of four acceptance criteria failed. The mean added latency was 34.97 ms with 139 ms for initial loading. A related policy can score highly while omitting the requested detail. Obsolete near copies also compete for five positions. Repeated wording makes this a stress test. These measurements exclude PostgreSQL and real-library traffic. The experiment lives exclusively in evaluation and test files.
