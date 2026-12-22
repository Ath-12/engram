# Engram golden evaluation set

`golden.yaml` contains 27 queries with source-checked answers and three queries without a relevant answer. Use the private corpus that matches the SHA-256 hashes in the [P4 snapshot](../docs/DATA.md). The snapshot contains 303,623 source tokens with `o200k_base`.

Each `expected` item is a claim with one or more acceptable source IDs. The automated runner credits a matching phrase when the returned note cites an accepted source. A claim gets credit once, even if more than one note matches it. An empty `expected` list marks a query that should return no results. Keep source files and the ID mapping local.

## How we will score it

- **Cited phrase recall@5** measures the share of expected claims with a phrase match and an accepted citation among the first five results. Finding one of two earns 50% for that query. Each of the 27 answerable queries has equal weight.
- **Expected-source hit@5** measures the share of answerable queries with at least one of the first five notes citing any accepted source. It shows whether retrieval found the right source. The note still needs to be checked for a correct answer. We report it across all 27 answerable queries and separately across covered answerable queries.
- **Mean reciprocal rank (MRR)** measures how soon the first credited result appears, on average. Rank 1 earns 1, rank 2 earns 1/2, and rank 3 earns 1/3. A query without a credited result in the first five earns 0. Average across the 27 answerable cases.
- **Routing** checks if the selected brain contains a searchable note citing at least one expected source ID, including notes outside the top five. The `brain` field is a provisional topic label for readers. The same rule works with the Core `Inbox` and with named brains after clustering in T16.
- **Empty results** are checked separately for G28–G30. Each passes only when retrieval returns zero notes after applying the similarity cutoff. Report how many of the three pass. These queries have no expected source IDs and are excluded from routing, recall, and MRR.

For a hand calculation, take two answerable queries. The first has two expected claims and finds one at rank 2. The second earns no credit. Cited phrase recall@5 is `(1/2 + 0) / 2 = 25%`, and MRR is `(1/2 + 0) / 2 = 0.25`.

The standalone scorer in `score.ts` takes each case's expected claims and results in retrieval order. For each result, the caller supplies its cited source IDs and the zero-based indexes of the claims the note supports. The scorer checks the sources and computes the metrics from those inputs. If there are no answerable cases, it returns `null` for recall and MRR and still reports the empty case counts.

## Run locally

Install the pinned workspace dependencies from the repository root with `pnpm install --frozen-lockfile`. Run the local retrieval evaluation and its package tests with the following commands.

```powershell
pnpm eval
pnpm --filter @engram/eval test
```

Apply the [current schema](../db/README.md#current-schema), then run from a clean checkout of the commit you want to measure. The local runner reads `.env.local`, embeds each query locally, and uses the app connection in `DATABASE_URL`. It matches active published source hashes to the frozen snapshot. Run it with a stable library during evaluation.

The v2 matcher applies NFKC normalization, lowercasing, and Unicode tokenization. It requires a consecutive phrase within a sentence or semicolon-delimited clause, keeps decimal separators and currency and percent signs, and checks that explicit negation markers match those in the expected phrase. V2 needs the exact golden sentence inside one returned sentence or clause, after normalization. It will be near zero when distilled notes paraphrase the facts. Golden facts G18 and G23 span two sentences and cannot match the current sentence-local v2 rule even if copied exactly. Assess factual accuracy separately with the private human worksheet. Coverage counts a query once if any acceptable frozen source has a published version that remains active. The covered-query metric still scores every claim in that query.

The runner appends one aggregate row to [RESULTS.md](RESULTS.md) after all queries finish. It reports cited phrase recall@5 over the 27 answerable cases, the three empty-case outcomes in aggregate, and an all-30 average that gives each empty case one for no results or zero otherwise. The two expected-source hit@5 columns use the same answerable and covered-query denominators. Covered metrics are unavailable when there are no covered queries. On each private run, the runner also creates a uniquely named Markdown worksheet under `.cache/eval/` with the query IDs, queries, expected facts, returned note texts and blank Answered? yes/no fields. It records each completed query, so an interrupted run may leave a partial worksheet. Git ignores this directory. The terminal and the results ledger receive only aggregate metrics. CI runs the scorer tests and a synthetic eval through real retrieval on disposable Postgres. See the [synthetic miss trace](../docs/EVAL-MISS.md).

## Distillation smoke command

From the repository root, run `pnpm distil:smoke` to distil the [synthetic sales call](fixtures/synthetic-sales-call.txt) using `LLM_PROVIDERS` and the other settings in [`.env.example`](../.env.example). The command reads `.env.local` if present and gives process environment variables precedence. Set `LLM_LOCAL_ONLY=true` to restrict it to loopback providers. The command is disabled in CI.

Each output line shows a note, its supporting quote and source reference, and the provider and model that produced it. Review details go to stderr. If an Ollama attempt exceeds the 60-second deadline, warm the configured model with a short local prompt before retrying.
