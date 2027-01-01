# How many notes to send: results

Run once on 1 January 2027. The [definitions and rules](README.md) were committed in `ac9937a` before any method ran.

**`search_memory` now sends 10 notes in a compact reply.** They cost 758 tokens on average. Five notes in the earlier format cost 1,256. Ten notes reached the chunk with the answer for 77 of 96 questions, and five reached it for 69.

D10 and H10 did not earn a holdout, so none was run.

## Setup

- Both sets of [`eval/source-reading`](../source-reading/README.md): 60 files, 96 questions with an answer and 24 without. Their earlier results were known, so this is used data.
- Scored by code. No AI was called. The embedding model ran on this computer.
- Tokens cover the whole JSON reply in `o200k_base`.

## Tokens per search

| Notes | Earlier format, mean | Compact, mean | Saved |
| ----- | -------------------- | ------------- | ----- |
| 5     | 1,256                | 408           | 67%   |
| 10    | 2,306                | 758           | 67%   |

The earlier format is now `full: true`. For every one of the 120 questions, 10 compact notes cost less than 5 notes in the earlier format.

## Both sets together

| Method  | Right file of 96 | Key chunk of 96 | Structured of 36 | Transcript of 36 | Linked of 24 | Empty of 24 | Mean tokens | Most tokens |
| ------- | ---------------- | --------------- | ---------------- | ---------------- | ------------ | ----------- | ----------- | ----------- |
| S5      | 88               | 69              | 27               | 24               | 18           | 0           | 408         | 481         |
| **S10** | 88               | 77              | 31               | 28               | 18           | 0           | 758         | 918         |
| D10     | 88               | 74              | 29               | 27               | 18           | 0           | 754         | 918         |
| H10     | 89               | 78              | 31               | 29               | 18           | 0           | 783         | 902         |

The columns from Structured to Linked count key chunks.

## Each set

The names are those of the earlier test. Both sets are used data here.

| Method | Tuning: file of 48 | Tuning: chunk | Tuning: tokens | Holdout: file of 48 | Holdout: chunk | Holdout: tokens |
| ------ | ------------------ | ------------- | -------------- | ------------------- | -------------- | --------------- |
| S5     | 43                 | 34            | 421            | 45                  | 35             | 396             |
| S10    | 43                 | 39            | 794            | 45                  | 38             | 722             |
| D10    | 43                 | 37            | 787            | 45                  | 37             | 720             |
| H10    | 44                 | 39            | 806            | 45                  | 39             | 761             |

## Rules

| Rule                                                           | Result                    | Passed |
| -------------------------------------------------------------- | ------------------------- | ------ |
| S10: compact reply costs no more than S5 in the earlier format | 758 against 1,256         | Yes    |
| S10: loses none of S5's hits                                   | 0 files and 0 chunks lost | Yes    |
| D10: at least 4 more key chunks than S10                       | 3 fewer                   | No     |
| D10: loses at most 2                                           | 3 lost                    | No     |
| H10: at least 4 more key chunks than S10                       | 1 more                    | No     |
| H10: loses at most 2                                           | 2 lost                    | Yes    |

- S10 always contains S5, so it could never lose a hit. Only the token rule was a real test.
- D10 gained nothing here. Skipping a third note from a file removed useful notes from long documents.
- H10 gained 3 questions and lost 2. That is too close to S10 to call.

## Limits

- This counts whether a note comes from the right place, not whether it states the answer. No AI answered or graded.
- Ten notes did not reach more right files than five on these sets. On Atharva's real files they might, because 20 notes found 18 of 19 there and 5 found 13. The [private check](private.ts) measures that.
- Ten compact notes still cost 350 tokens more than five compact notes.
- No method returned an empty result for the 24 questions without an answer. Ten notes mean more unrelated text in those cases.
- The sets hold 30 files each, with made-up IDs, one brain and no contradictions. Notes with several sources or contradictions cost more.
- MCP sends the reply twice, as text and as structured content. One copy is counted. A client that shows both to its model pays twice, before and after this change.
