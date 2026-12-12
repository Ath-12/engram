# Engram golden evaluation set

`golden.yaml` contains 27 queries with source-checked answers and three queries without a relevant answer. Use the private corpus that matches the SHA-256 hashes in the [P4 snapshot](../docs/DATA.md). The snapshot contains 303,623 source tokens with `o200k_base`.

Each `expected` item is a claim with one or more acceptable source IDs. A result matches the claim when the returned note supports the fact and its citation points to an accepted source. A claim gets credit once, even if more than one note supports it. An empty `expected` list marks a query that should return no results. Keep source files and the ID mapping local.

## How we will score it

- **Recall@5** means how many of the expected claims we find in the first five results. Finding one of two claims gives 50% recall for that query. Average the query scores across the 27 answerable cases, giving each query equal weight.
- **Mean reciprocal rank (MRR)** means how soon the first relevant result appears, on average. Rank 1 earns 1, rank 2 earns 1/2, and rank 3 earns 1/3. Use the same five results. A query with no relevant result in those five earns 0. Average across the 27 answerable cases.
- **Routing** checks if the selected brain contains a searchable note citing at least one expected source ID, including notes outside the top five. The `brain` field is a provisional topic label for readers. The same rule works with the Core `Inbox` and with named brains after clustering in T16.
- **Empty results** are checked separately for G28–G30. Each passes only when retrieval returns zero notes after applying the similarity cutoff. Report how many of the three pass. These queries have no expected source IDs and are excluded from routing, recall, and MRR.

For a hand calculation, take two answerable queries. The first has two expected claims and finds one at rank 2. The second finds nothing relevant. Mean recall@5 is `(1/2 + 0) / 2 = 25%`, and MRR is `(1/2 + 0) / 2 = 0.25`.

The standalone scorer in `score.ts` takes each case's expected claims and results in retrieval order. For each result, the caller supplies its cited source IDs and the zero-based indexes of the claims the note supports. The scorer checks the sources and computes the metrics from those inputs. If there are no answerable cases, it returns `null` for recall and MRR and still reports the empty case counts.

## Run locally

Install the pinned workspace dependencies from the repository root with `pnpm install --frozen-lockfile`. Run the local retrieval evaluation and its package tests with the following commands.

```powershell
pnpm eval
pnpm --filter @engram/eval test
```

Apply the [current schema](../db/README.md#current-schema), then run from a clean checkout of the commit you want to measure. The local runner reads `.env.local`, embeds each query locally, and uses the app connection in `DATABASE_URL`. It matches active published source hashes to the frozen snapshot. Run it with a stable library during evaluation.

If the evaluator reports a migration error, use the storage guide's current schema as the setup requirement. The generic diagnostic still names the older `0007` migration.

The automated fact judgment is conservative. Both the note and the golden fact undergo NFKC normalization, lowercasing and Unicode word tokenization. The note must contain the complete fact as consecutive words and cite an accepted source. Paraphrases can miss. Coverage counts a query once if any acceptable frozen source has a published version that remains active. Covered-query recall still scores every claim for that query. With only one of 16 sources, expect a low overall score.

The runner appends one aggregate row to [RESULTS.md](RESULTS.md) after all queries finish. It reports P4 recall over the 27 answerable cases, the three empty-case outcomes in aggregate, and an all-30 average that gives each empty case one for no results or zero otherwise. Covered recall is unavailable when there are no covered queries. CI runs the scorer tests and a synthetic eval through real retrieval on disposable Postgres.

## Distillation smoke command

From the repository root, run `pnpm distil:smoke` to distil the [synthetic sales call](fixtures/synthetic-sales-call.txt) using `LLM_PROVIDERS` and the other settings in [`.env.example`](../.env.example). The command reads `.env.local` if present and gives process environment variables precedence. Set `LLM_LOCAL_ONLY=true` to restrict it to loopback providers. The command is disabled in CI.

Each output line shows a note, its supporting quote and source reference, and the provider and model that produced it. Review details go to stderr. If an Ollama attempt exceeds the 60-second deadline, warm the configured model with a short local prompt before retrying.
