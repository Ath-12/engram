# How many notes to send: definitions

Written on 1 January 2027 and committed before any method ran. Results are in [RESULTS.md](RESULTS.md) once the run is finished.

## Data

Both sets in [`eval/source-reading`](../source-reading/README.md), with their saved notes and questions: 96 questions with an answer and 24 without. Their earlier results are known, so this is **used data for tuning, never a holdout**. Nothing here uses `eval/golden.yaml`.

## Methods

| Code | Notes sent                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S5   | The best 5 of today's ranking                                                                                                                                      |
| S10  | The best 10 of today's ranking                                                                                                                                     |
| D10  | From the best 20, take notes in rank order but skip a third note from the same file, up to 10. If places are empty, fill them with the skipped notes in rank order |
| H10  | The best 10 after joining today's ranking with a BM25 keyword ranking                                                                                              |

- **Today's ranking** is the production model, the 0.30 cutoff and the production score.
- **BM25** is a classic keyword score that favours rare words. It ranks every note of the set that shares a word with the question, including notes under the 0.30 cutoff. k1 is 1.2, b is 0.75, and words are split as in the production ranking, without its stop words.
- **Joining** uses reciprocal rank fusion: a note scores 1 / (60 + its place) in each full ranking, and the two are added. Equal scores go by note ID.

No other variants are tried.

## Scoring, by code only

- **Right file:** a sent note comes from the file with the key quote.
- **Key chunk:** a sent note comes from a chunk that holds the whole key quote.
- A question marked as needing two places counts only when both quotes are reached. For other questions one key quote is enough.
- **Empty:** how many of the 24 questions without an answer return no notes.

## Tokens

The whole JSON reply of `search_memory` in `o200k_base`, for all 120 questions. IDs are made-up UUIDs, every note sits in one brain and there are no contradictions. S5 is also counted in the full format that `search_memory` returned before this change. MCP sends the JSON twice, as text and as structured data. One copy is counted.

## Rules

[`methods.ts`](methods.ts) holds them.

1. **S10 becomes the default** if its compact reply costs no more on average than S5 in the full format, and it loses none of S5's hits (files and chunks).
2. **D10 or H10 is worth a holdout** only if it reaches the key chunk for at least 4 more questions than S10 over both sets together, and loses at most 2 that S10 reached.
3. If both are worth it, the one with more key chunks goes on, then fewer losses, then fewer tokens.
