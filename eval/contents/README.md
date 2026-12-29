# File selection experiment

## Frozen protocol, 29 December 2026

Base c80f26c. Use Node 22.17.0 with the pinned MiniLM files already in MODEL_CACHE_DIR. No database or provider. From the root, use `node --experimental-transform-types eval/contents/calibrate.ts` for A alone on tuning. Before comparing methods this found 31/45 (68.9%), inside the required 50–75% band.

The two text banks and the seeded generator define both libraries completely. Each domain supplies three unique target notes and one missing fact. The first question in each domain has an explicit file, topic or date clue beyond the fact itself. A later import supersedes some old facts. Only the designated target counts. Short and long files mix background templates with standalone facts, hidden side topics, opaque labels and near copies. All notes are eligible regardless of brain assignment. This is a synthetic stress test. Repeated templates and sparse answers limit generalization.

1. Run `node --experimental-transform-types eval/contents/trial.ts tune packet`. Give only this packet to a fresh agent. Save one JSON object keyed by question number with zero to three distinct numeric file IDs per question. Commit before scoring.
2. Score via `node --experimental-transform-types eval/contents/trial.ts tune`. Select from B through E by passing all gates first, then most exact hits, fewest lost hits, most correct empties, fewest wrong empties, lowest mean tokens, then alphabetical order. Commit that letter in candidate.txt before generating the second packet.
3. Use the same packet procedure with holdout in a new clean context. Commit picks before running holdout once with A and the frozen candidate only. The scorer reserves its output exclusively. Do not rerun scored holdouts.

**Win only if all four hold on holdout** against A. Require a net increase of at least 4 exact note hits in five out of 45, at most 2 previously correct questions lost, at least as many correctly empty responses out of 15, and at most 5,000 mean tokens over all 60. Compare unrounded numbers.

- A uses production local normalized embeddings, exact dot products above 0.30 and production reranking. Full scanning retains every potential winner of the SQL pruning bound, subject to vector rounding.
- B uses BM25 over note text with k1 1.2, b 0.75, production term normalization and stop words, positive IDF, positive scores only. C recomputes BM25 statistics within the picked files. D restricts A to those files. Empty picks yield no C or D hits.
- E keeps A's first three and takes up to two further distinct notes in D order, filling from A. Tuning also measures D with the correct file supplied and no file for unknowns. This diagnostic gets free routing and perfect knowledge of missing answers. The cosine cutoff still applies.

A right file means a returned note comes from the target file. Count empty lists separately by answerability. Report warm mean wall milliseconds for retrieval including query embedding, scope construction and ranking, excluding offline file picking, corpus preparation, token accounting, database and network time. E runs both branches independently. Charge o200k_base per returned note text plus the entire exact grouped contents string once for C, D and E on every question, even empty ones. No question, pick response, transport or citation overhead. Blind picking is batched across questions, but contents tokens are charged per question.
