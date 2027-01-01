# Searching the original text: results

Run on 2 January 2027. The [rules](README.md) were committed in `031932c` before anything was scored, and the choice in `69b6f14`. The check ran once, in `d3b8b82`.

**M1 passed every mark.** Five notes and two passages of original text held the evidence for 38 of 48 questions, against 30 for today's 10 notes. They cost 565 tokens on average against 439.

**It is not built.** On Atharva's real library, M1 stated the expected fact for 8 of 19 questions, against 7 for N10. See the [private check](#private-check). Pull request: [draft #70](https://github.com/Ath-12/engram/pull/70).

The public test measures whether the reply holds the evidence, not whether an AI answers correctly.

## Tuning: 96 used questions

All 60 files, 1,212 notes and 711 passages were searched together. A passage has 126 tokens on average and 180 at most.

| Method | Found  | Gained | Lost | Mean tokens | Most tokens | Split quotes |
| ------ | ------ | ------ | ---- | ----------- | ----------- | ------------ |
| N10    | 55     | –      | –    | 447         | 521         | 0            |
| **M1** | **65** | 17     | 7    | 563         | 689         | 0            |
| M2     | 65     | 19     | 9    | 645         | 781         | 0            |

Both stay within 1.5 times N10's tokens and find the same number. M1 was chosen because it loses fewer.

| Found, by group  | N10 | M1  | M2  |
| ---------------- | --- | --- | --- |
| Structured of 36 | 24  | 22  | 21  |
| Transcript of 36 | 17  | 25  | 26  |
| Linked of 24     | 14  | 18  | 18  |

**On structured documents M1 did worse here**, with 3 gained and 5 lost.

Scorer check: N10 reaches the key chunk for 76 of 96 questions, the same as in [better matching](../better-matching/RESULTS.md). A separate comparison of plain text agreed with the scores.

## Check: 48 questions, run once

Passages had never been scored on these questions. The questions themselves had been used before, to compare note indexes.

| Group            | N10 found | M1 found | Gained | Lost | N10 tokens | M1 tokens | Split quotes |
| ---------------- | --------- | -------- | ------ | ---- | ---------- | --------- | ------------ |
| Transcript of 24 | 12        | 16       | 5      | 1    | 464        | 588       | 0            |
| Structured of 14 | 12        | 13       | 1      | 0    | 422        | 548       | 0            |
| Short of 10      | 6         | 9        | 3      | 0    | 401        | 535       | 0            |
| **All 48**       | 30        | **38**   | 9      | 1    | 439        | 565       | 0            |

| Pass mark                                | Result                | Passed |
| ---------------------------------------- | --------------------- | ------ |
| At least 4 more questions found than N10 | 38 against 30, 8 more | Yes    |
| At most 2 lost                           | 1 lost                | Yes    |
| At most 1.5 times N10's mean tokens      | 1.29 times            | Yes    |

**Split quotes never happened**, on tuning or on the check. Every key quote is whole in some passage, because passages are cut at sentence ends and most quotes are one sentence. The strict rule therefore cost M1 nothing.

## Three questions where they differed

| Question                                                                                                                                                   | N10                                                                               | M1                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| "how much cash did the founders have in the account around when covid pushed them out of california?" (transcript)                                         | Missed. No note has the amount                                                    | Found. "Our bank balance was $205K this day."                              |
| "after we switched bike insurance companies, how much do we pay ourselves on each claim?" (short)                                                          | Missed, and misleading: a note gives the old excess of 250                        | Found. The decision record says "Excess 350 per claim"                     |
| "in the story about raising a seed round, what share of people picked the version the company ran for them instead of running it themselves?" (transcript) | Found. The 6th note says "Around 60% of PostHog's users chose its hosted version" | **Lost.** M1 sends only 5 notes, and its 2 passages came from other places |

All ten differences were read by the agent. In each of the nine gains, no returned note states the answer.

## A closer look, after the check

These numbers explain the result. They were not in the rules and change nothing.

- **Facts that were never saved as a note:** for 9 of the 48 questions, no note in the library holds the evidence. N10 can't find those. M1 found 5 of them.
- **Facts with a saved note:** M1 found 33 of 39 and N10 found 30.
- **Where M1's evidence came from:** 23 times from notes and passages, 9 times only from a passage and 6 times only from a note.
- **Used quotes:** 23 of the 48 quotes overlap the quote of a tuning question. M1 is 5 ahead on those (20 against 15) and 3 ahead on the other 25 (18 against 15).

## Limits

- **Evidence, not answers.** No AI answered anything. A note counts as evidence when its saved quote overlaps the key quote, even if the note leaves out the fact.
- **Passing here is not enough.** This method and better matching both passed on these files, and neither earned its place on the real library.
- **Small numbers.** One question is 2 points of 100.
- The question writers worked from the original text, which may favour searching it.
- The notes came from Haiku 5.5, which copied quotes almost perfectly. The real import loses more notes.
- The transcripts are public documents turned into transcripts. Real speech has less punctuation, so more passages will be cut at a space.
- Not compared with an agent that searches and then opens originals with `read_source_passage`, which exists today.
- Not tested: Hindi, a brain filter, several `needs` in one call, search time in Postgres, or when a search should return nothing.

## Private check

Atharva ran it on the real library for the 19 covered questions in `eval/golden.yaml`. The agent saw only these counts. All 33 original files were found: 2.73 MB, cut into 4,451 passages.

| Method | States the expected fact | Gained | Lost | Mean tokens |
| ------ | ------------------------ | ------ | ---- | ----------- |
| N10    | 7 of 19                  | –      | –    | 685         |
| M1     | 8 of 19                  | 2      | 1    | 703         |

- Neither method answered 10 of the questions.
- Three close calls were marked against M1.
- **The grading was not blind.** The grader had seen the key.

Atharva's rule, set before the check, needed at least 4 more answers and at most 1 lost. **M1 gained only 1 overall, so it is not built.**

```powershell
node --env-file=E:/Projects/Engram/.env.local --experimental-transform-types --no-warnings E:/Projects/Engram-original-text-search/eval/original-text/private.ts
```

It reads the library and the originals, embeds passages in memory, changes nothing in the database and calls no AI provider. The screen shows counts only. A worksheet and its key go to `.cache\eval\` of that worktree. If an original is missing, the question stays in and is marked.

It was tested end to end on a made-up library in a throwaway database: 12 public files, one of them retired, one original missing and one note typed by hand.

## The same questions in a chat

Atharva then asked a fresh Claude chat with Engram the same 19 questions, with today's search and no passages. It put 2 to 4 wordings of each question in one search, searched once more if needed and opened up to two sources with `read_source_passage`.

| Right | Partly right | Wrong | "Not found" |
| ----- | ------------ | ----- | ----------- |
| 13    | 2            | 1     | 3           |

It used 29 searches and opened 10 sources. Atharva's rule was at least 11 right and at most 1 wrong, so **it passed**. The tool description and the `engram-memory` skill now teach this. The one wrong answer came from a different video about a different app, so the skill also says to check that a note is about the same thing.

Read this with care:

- It was one run, graded by Atharva's coach.
- It can't be compared directly with the 7 of 19 for N10 above. That was graded from the notes of one plain search, not from an AI's answers.
- Rewording, the second search and the opened sources were used together, so the test does not show how much each one helped.

## What building it would need

This is a record only. It is not built.

1. **A place for the original text.** Postgres has the position of each chunk today, but not its text.
   - **In the database:** a table with each passage's text, position and vector. It is the simplest and works without the files. It also puts a full copy of every private file on Neon, where only notes and quotes are now.
   - **On this computer:** only positions and vectors in the database, and the text read from `ENGRAM_IMPORT_ROOT`. The text stays private, but search then depends on the files being there. Finding a file by its hash reads the whole folder today, so it would need a saved path.
2. **Space.** The 60 test files hold 0.41 MB of text in 710 passages. Vectors add 1,540 bytes per passage, so text and vectors together are about 3.6 times the original, before Postgres's own overhead. The real library has 2.73 MB in 4,451 passages, so about 10 MB.
3. **Embedding once.** About 16 ms per passage on this PC, so about 27 seconds per MB of text, without the database. No AI provider is needed.
4. **A migration**, the same access rules as notes, and a step that fills in files that are already imported. Files whose original is missing stay without passages.
5. **Corrected files.** The new passages must be ready before the new version is published, and the swap must happen in the same transaction that retires the old file. Otherwise search could mix old and new text.
6. **Retired files.** Their passages must disappear from search at once, as their notes do. Someone must decide whether the stored text is then deleted or kept.
7. **Search and its reply.** A second ranking in both search paths, a clear label for original text, token counts that include it, and rules for `needs`, a chosen brain and `k`. Passages belong to no brain today.
8. **Untrusted text.** Whole passages reach the agent, so more text written by others does too. They need the same handling as notes.
9. **The rest:** the dashboard, the demo and its saved searches, the npm package and an upgrade step for existing libraries.

## Repeat it

Build the files with `source-reading/build.ts` first and set `MODEL_CACHE_DIR`.

```powershell
node --experimental-transform-types eval/original-text/run.ts data
node --experimental-transform-types eval/original-text/run.ts tuning
```

`check` refuses to run a second time.
