# Searching the original text: the rules

Written on 2 January 2027 and committed before any method was scored. Results go in [RESULTS.md](RESULTS.md).

**Question:** do a few passages of original text, found by their own search, beat 10 notes at a similar token cost? This is a test only. Production search, the database, the MCP tools and the dream stay as they are.

## Methods

| Name | Returns                          |
| ---- | -------------------------------- |
| N10  | Today's best 10 notes            |
| M1   | Best 5 notes and best 2 passages |
| M2   | Best 3 notes and best 3 passages |

- **Passages** are cut as in method C of [`source-reading`](../source-reading/README.md): whole lines or sentences, packed up to 180 tokens inside one section. A heading without text joins the section below it. If the model can't read a passage completely, it is halved at the sentence end nearest to its middle. Only one sentence that is too long alone is cut at a space.
- **Ranking** is the same for notes and passages: MiniLM, the 0.30 cutoff, and today's score of 85% meaning and 15% shared words. Passages are ranked on their own, whatever notes were found.
- A passage that overlaps a better one is skipped, and the next one takes its place.

## Data

All 60 files and 1,212 saved notes of `source-reading`, searched together.

- **Tuning:** its 96 questions with an answer.
- **Check, once:** the 48 questions of [`better-matching`](../better-matching/README.md). Passages have never been scored on them, but the questions have been used before to compare note indexes, so they are not new.

## Scoring, by code only

This measures whether a reply holds the **evidence**. It does not measure final answers.

- **A passage** holds a key quote only if it contains the whole quote.
- **A note** holds it if its saved quote comes from the same file and shares at least half of the characters of the shorter of the two quotes. This is generous to notes: the note's own text may still leave out the fact.
- A question marked as needing two places needs both quotes. For other questions one is enough.
- **Split quotes are only counted.** A quote is split if no returned passage holds all of it but two or more returned passages together do. They never make a question found. Each table shows how many quotes were split, and how many questions were missed only because of that.
- **Tokens** are those of the whole reply in today's text format, with file names, headings, times and short IDs. A passage stands where a note would, marked "Original text". The format calls everything a note, so the first line says "7 closest notes" for M1.

## Choosing M1 or M2 on tuning

In this order: at most 1.5 times N10's mean tokens, most questions found, fewest lost that N10 found, fewest mean tokens, M1.

## Pass marks on the 48 questions

The choice passes only if all are true:

1. It finds the evidence for at least 4 more questions than N10.
2. It loses at most 2 that N10 found.
3. It uses at most 1.5 times N10's mean tokens.

Transcripts, structured documents and short files are also reported separately. [`methods.ts`](methods.ts) holds the rules in code. Even if the choice passes, nothing is built in this task.

## Private check

Atharva runs it on the real library with the covered questions of `eval/golden.yaml`, whatever the result here. It writes a worksheet with both replies in random order. His coach grades it with a rule fixed in advance: **a reply counts only if it states the expected fact**. Passages look different from notes, so the order can't fully hide the method.

Atharva's rule, also fixed in advance: this is built only if the choice answers at least 4 more of the 19 questions than N10 and loses at most 1.
