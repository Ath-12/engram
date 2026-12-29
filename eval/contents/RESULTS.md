# Contents search results · 29 December 2026

**Keep current search.** E recovered two more exact notes on holdout. It needed four. Both gains came from questions with a file clue. It spent about 2,690 extra tokens per question and still returned something on 13 of the 15 questions with no answer.

## What was frozen

[Protocol and reproduction](README.md) · [tuning picks](tune-picks.json) · [holdout picks](holdout-picks.json) · [tuning ranks](tune-results.json) · [holdout ranks](holdout-results.json)

- `a15c215` froze both libraries, the scorer and marks after A found 31/45 on tuning. Each library has 400 files, 30 with at least 40 notes. Tuning has 2,965 notes and holdout has 3,002.
- `a6fc8ba` locked tuning picks before comparing all methods. E was the strongest candidate with 32 exact hits and no losses. No candidate cleared all marks on tuning.
- `1f28593` locked E. `b8c5155` locked holdout picks before the only A/E run. Two fresh agents received only their respective numbered questions and grouped file list. Neither saw any notes or answer key.

## All 60 questions per library

Note and file count hits in five. Wrongly empty counts answerable questions with no returned notes. Correctly empty counts unanswered questions with no returned notes. Tokens and warm retrieval milliseconds are means across all 60. The list costs 2,544 tokens on tuning and 2,690 on holdout. Time excludes the agent's selection step, so these are not end-to-end latencies.

| Method | Note /45 | File /45 | Wrongly empty /45 | Correctly empty /15 | Tokens | ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tuning A | 31 | 32 | 3 | 0 | 59.5 | 5.29 |
| Tuning B | 21 | 22 | 3 | 4 | 51.5 | 2.52 |
| Tuning C | 12 | 14 | 8 | 6 | 2587.0 | 0.07 |
| Tuning D | 15 | 15 | 10 | 3 | 2592.3 | 2.56 |
| Tuning E | 32 | 33 | 3 | 0 | 2603.1 | 7.56 |
| Tuning oracle | 37 | 41 | 4 | 15 | 18.15 | 1.82 |
| Holdout A | 26 | 27 | 3 | 2 | 49.3 | 4.63 |
| Holdout E | 28 | 33 | 3 | 2 | 2739.5 | 6.73 |

A searches all notes with current ranking. B uses BM25 across all notes. C uses BM25 in selected files. D uses current ranking in selected files. E keeps the first three A results and adds up to two new D results, filling gaps from A. The oracle gives D the correct file or no file for a missing fact. It was excluded from selection. Even with the file supplied, eight target notes missed the cutoff or the top five.

## The 15 answerable questions with a file, topic or date clue

| Method | Note /15 | File /15 | Wrongly empty /15 | Tokens | ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tuning A | 9 | 9 | 0 | 66.5 | 5.15 |
| Tuning B | 6 | 6 | 0 | 60.6 | 2.69 |
| Tuning C | 9 | 11 | 0 | 2584.1 | 0.07 |
| Tuning D | 12 | 12 | 0 | 2601.2 | 2.59 |
| Tuning E | 10 | 11 | 0 | 2609.1 | 7.75 |
| Tuning oracle | 12 | 14 | 1 | 25.07 | 2.40 |
| Holdout A | 6 | 7 | 0 | 62.7 | 4.76 |
| Holdout E | 8 | 13 | 0 | 2752.7 | 7.04 |

The agents picked the right file for all 15 clues on each split, but only 3/30 and 5/30 of the other answerable questions respectively. Restricting to picks alone cost D 19 previously correct answers on tuning. On holdout, A and E both found 20/30 notes without explicit clues. The mix improved file hits by six overall but converted just two of those into exact note hits.

## Holdout decision

| Fixed requirement | Observed | Result |
| --- | --- | --- |
| At least 4 more exact notes | 28 − 26 = 2 | Fail |
| Lose at most 2 of A's hits | 0 lost | Pass |
| At least as many correct empties | 2 each | Pass |
| At most 5,000 mean tokens | 2,739.5 | Pass |

- Q42, “what's our target yield for espresso from lot 92?” E returned the 38 gram shot at rank four. A missed the file.
- Q53, “did we bump up the cream in the truffle batch?” E found the 320 ml note at rank five. A missed the current file.
- Q7, “where are we warming up on the spring tour now?” E reached the right file at rank four but returned note 026-02 instead of 026-04. Neither method found the answer.

No production, contract, schema or grant changes. The library and one set of selections per split are synthetic evidence only. Keep this holdout closed.
