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

Install the pinned workspace dependencies from the repository root with `pnpm install --frozen-lockfile`. Run the fixture loader and the evaluation package tests with:

```powershell
pnpm eval
pnpm --filter @engram/eval test
```

The runner loads the YAML and prints `not implemented` until T09 connects it to retrieval. The standalone scorer and its hand-calculated checks are the T02 deliverables. [Backlog](../docs/BACKLOG.md#core--due-december-14-2026)

## Distillation smoke command

From the repository root, run `pnpm distil:smoke` to distil the [synthetic sales call](fixtures/synthetic-sales-call.txt) using `LLM_PROVIDERS` and the other settings in [`.env.example`](../.env.example). The command reads `.env.local` if present and gives process environment variables precedence. Set `LLM_LOCAL_ONLY=true` to restrict it to loopback providers. The command is disabled in CI.

Each output line shows a note, its supporting quote and source reference, and the provider and model that produced it. Review details go to stderr. If an Ollama attempt exceeds the 60-second deadline, warm the configured model with a short local prompt before retrying.
