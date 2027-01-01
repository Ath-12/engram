# Source reading: results

Run on 1 January 2027. The [protocol and pass marks](README.md) were committed before any search ran.

**Method B won.** It returns the best five notes, then opens the original text around the quotes of two of them. On the holdout questions it found 31 of 48 answers. The best five notes alone found 18.

PageIndex found more on the three structured documents, but it read about 7 times as many tokens as B. See [PageIndex](#pageindex).

## Setup

- Two separate sets, tuning and holdout. Each has 30 files: 3 structured public documents, 3 public documents turned into transcripts and 24 made-up business files.
- Each set has 60 questions: 18 about the structured documents, 18 about the transcripts, 12 that need linked files and 12 without an answer.
- Notes were written by Haiku 5.5 with Engram's import rules and quote checks. Sonnet 5.6 did every other model step.
- Each model step was a fresh agent that saw only its own text. Graders did not know which method they graded.
- "Found" means the returned text holds the whole key fact. "Partly" does not count.
- Tokens are counted with `o200k_base` and cover everything an AI must read to answer.

## Methods

| Name    | Returns                                                                  |
| ------- | ------------------------------------------------------------------------ |
| A5, A20 | Engram's best 5 or 20 notes                                              |
| B       | A5, plus the original text around the quotes of 2 notes                  |
| C       | 3 notes and 3 passages of about 180 tokens                               |
| D       | An AI reads the file list and section trees, then opens up to 2 sections |
| E       | C's search picks 3 files, then an AI picks up to 2 sections              |
| G       | A5, plus up to 5 notes linked in a small context graph                   |

## Tuning

| Method | Found of 48 | Structured of 18 | Transcript of 18 | Linked of 12 | Contradicts | Mean tokens | Most tokens | Search ms |
| ------ | ----------- | ---------------- | ---------------- | ------------ | ----------- | ----------- | ----------- | --------- |
| A5     | 21          | 9                | 7                | 5            | 2           | 199         | 248         | 15        |
| A20    | 27          | 12               | 9                | 6            | 1           | 718         | 946         | 14        |
| **B**  | **36**      | 14               | 13               | 9            | 0           | 697         | 819         | 38        |
| C      | 35          | 13               | 13               | 9            | 1           | 577         | 691         | 19        |
| D      | 35          | 14               | 14               | 7            | 1           | 2,098       | 3,480       | agent     |
| E      | 36          | 13               | 15               | 8            | 0           | 1,754       | 3,663       | agent     |
| G      | 25          | 9                | 7                | 9            | 1           | 250         | 431         | 15        |

- D and E went over the 1,500 token limit. D also lost 4 answers that A5 found, and E lost 2.
- B and C passed every mark that applies to tuning. B found one more answer, so it became the candidate.
- No method returned an empty result for the 12 questions without an answer.
- D and E needed about 1 second of agent time per question, because questions were answered in batches. Asked one at a time they would be slower.

## Holdout, run once

| Method | Mean tokens | Found of 48 | Structured of 18 | Transcript of 18 | Linked of 12 | Contradicts | Most tokens |
| ------ | ----------- | ----------- | ---------------- | ---------------- | ------------ | ----------- | ----------- |
| A5     | 183         | 18          | 9                | 6                | 3            | 0           | 225         |
| A20    | 606         | 21          | 10               | 7                | 4            | 0           | 788         |
| **B**  | **652**     | **31**      | 13               | 8                | 10           | 0           | 807         |
| G      | 236         | 18          | 9                | 6                | 3            | 0           | 428         |

Final answers written by a fresh agent from the returned text only:

| Method | Right | Wrong | Missed | Correctly empty of 12 |
| ------ | ----- | ----- | ------ | --------------------- |
| A5     | 21    | 0     | 27     | 12                    |
| B      | 33    | 0     | 15     | 12                    |

## Pass marks for B

| Mark                                | Result  | Passed |
| ----------------------------------- | ------- | ------ |
| At least 5 more answers than A5     | 13 more | Yes    |
| At least 2 more answers than A20    | 10 more | Yes    |
| At most 2 answers lost from A5      | 0 lost  | Yes    |
| No more wrong final answers than A5 | 0 and 0 | Yes    |
| At most 1,500 tokens per question   | 652     | Yes    |

**The context graph failed.** It needed 3 more linked answers than A5 and found none on holdout. On tuning it had found 4 more, so that gain did not repeat.

## Three questions where the methods differ

**Why are we washing the hire costumes ourselves now?** (linked)

- A5 returned "From 4 January hired costumes are cleaned in-house by a volunteer team" without the reason. Its final answer was "Not in the files".
- B also returned the original: "Samphire lost a waistcoat and two cravats in November and now want 19 per costume with a 10 day turnaround. Too slow for back-to-back hires."

**How much yearly revenue should I sell myself before letting others run my playbook?** (transcript)

- A5 returned "around $1M in ARR, with a minimum of $500K if sales feel easy and repeatable". The other half of the rule was missing.
- B's text included it: "more than $1M if you are still feeling things are different every time you sell".

**How were outside add-ons supposed to be handled in a hardware community?** (structured)

- A5 returned only "keep an open attitude towards unstable features and extensions".
- B's text had the exact label: "external and unsupported by mainline development".

## Where the grader and the code disagree

Code checks whether each key quote was returned word for word. Every disagreement was read.

- **Tuning:** 22 cases, always graded "found" with one of two quotes returned word for word. The grader was right 21 times. For Q36, method D never returned the HIPAA part. The grade was left as it was. Without it D has 34, and the choice of B stays the same.
- **Holdout:** 7 cases, all for B: Q02, Q07, Q14, Q21, Q38, Q41 and Q42. The grader was right each time. The missing half was in a note or in different words.

## One-time preparation tokens

| Step           | Read   | Written | Needed by        |
| -------------- | ------ | ------- | ---------------- |
| Notes, tuning  | 56,612 | 32,505  | A5, A20, B, C, G |
| Notes, holdout | 54,080 | 34,569  | A5, A20, B, G    |
| Links, tuning  | 14,037 | 5,918   | G                |
| Links, holdout | 12,171 | 3,522   | G                |

B needs nothing beyond the notes Engram already makes. Passages and section trees were made by code without an AI. These counts leave out each agent's own instructions and thinking.

## PageIndex

Version 0.8.13 read PDFs of the three structured holdout documents and answered their 18 questions. Haiku 5.5 built its index and Sonnet 5.6 answered. It was not told which document held the answer. It was a reference only and could not win this test.

The same 18 questions for every row:

| Method    | Found of 18 | Right final answers | Wrong      | Tokens read per question |
| --------- | ----------- | ------------------- | ---------- | ------------------------ |
| A5        | 9           | 11                  | 0          | 180                      |
| A20       | 10          | not tested          | not tested | 672                      |
| B         | 13          | 14                  | 0          | 718                      |
| PageIndex | 17          | 18                  | 0          | 4,815                    |

**Fewer tokens?** No. PageIndex read about 27 times as many tokens as five notes and 7 times as many as B. Its highest was 8,033. The three documents hold 6,001 to 6,757 tokens each, so it read about three quarters of a document for each question. In 4 of the 18 it opened every page.

**Found more?** Yes, on these documents. It found 4 more than B and 8 more than five notes.

Two token counts, which are not the same thing:

- **Text read, 4,815:** the document overview, section trees and pages, counted with `o200k_base` like every other method.
- **PageIndex's own usage, 16,642 in and 413 out:** everything Claude Code billed or read from its cache, in Claude's own tokens. It also includes instructions and tool descriptions, and it counts text again on each step.

Preparing the index took 42 model calls, 80,179 tokens in, 13,274 out and 71 seconds. An answer took 5.9 seconds on average.

Read this comparison with care:

- PageIndex searched 3 documents. Engram searched all 30 files of the set.
- It may use the model's own knowledge. For Q10 its pages held only part of the answer, and it filled the gap itself. B's answering agent was told to use the returned text only.
- It was not asked about transcripts, linked files or questions without an answer.
- The grader and the code disagreed once, on Q01. One quote was broken up in the PDF. The grader was right.

The first tries stopped at sign-in, because the command-line Claude login had expired. Atharva renewed it and the run then worked. [Runner](pageindex_run.py) · [scoring](pageindex.ts) · [numbers](holdout/pageindex-results.json)

## Limits

- 7 of the 12 public documents come from PostHog, and the 48 short files are made up. Real files may behave differently.
- Haiku copied quotes almost perfectly here. Engram's real import loses more notes, which could help or hurt B.
- The test always opened two sources. A real agent must decide to call the tool.
- Tokens cover the text itself. Real MCP results also carry IDs, citations and JSON.
- B still missed 15 of 48 final answers, 10 of them from transcripts.
- Models wrote, answered and graded the questions. No person checked the whole set.
- Model steps were batched into packets, not asked one call at a time.

[Changes after the freeze](CHANGES.md)
