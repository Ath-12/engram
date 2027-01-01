# Better matching: results

Run on 2 January 2027. The [rules](README.md) were committed in `0ca91aa` before any index was scored, the choice in `4f4ca54` and the unread questions in `ae9c97c`. The holdout ran once.

**B is not built. It passed this test but lost on Atharva's real library**, where 10 notes reached a right file for 10 of 19 questions, against 12 today. See the [private check](#private-check). Search stays as it is. Pull request: [draft #68](https://github.com/Ath-12/engram/pull/68).

**B on the holdout:** today's model, with the file title and section heading embedded above the note. In the top 10 it reached the key chunk for 45 of 48 new questions, against 41 today. It gained 5 and lost 1. That is exactly the 4 more that it needed, so the margin is thin. Neither new model earned its place.

Nothing was built. Production search, the database, the stored embeddings and the dream are unchanged.

## Tuning: 96 used questions

All 60 files and 1,212 notes were searched together.

| Index                    | Right file, top 5 | Right file, top 10 | Key chunk, top 5 | Key chunk, top 10 | Gained | Lost | Slowest question |
| ------------------------ | ----------------- | ------------------ | ---------------- | ----------------- | ------ | ---- | ---------------- |
| A: MiniLM, note only     | 88                | 88                 | 68               | 76                | –      | –    | 13 ms            |
| **B: MiniLM, title too** | 86                | 88                 | 71               | **80**            | 6      | 2    | 4 ms             |
| C: e5, note only         | 88                | 90                 | 70               | 76                | 5      | 5    | 10 ms            |
| D: e5, title too         | 88                | 89                 | 71               | 79                | 5      | 2    | 10 ms            |
| E: bge, note only        | 84                | 89                 | 66               | 75                | 5      | 6    | 9 ms             |
| F: bge, title too        | 86                | 88                 | 71               | 76                | 5      | 5    | 20 ms            |

"Gained" and "lost" compare key chunks in the top 10 with A. B had the most key chunks, so no tie-break was needed.

Key chunk in the top 10, by group:

| Group            | A   | B   | C   | D   | E   | F   |
| ---------------- | --- | --- | --- | --- | --- | --- |
| Structured of 36 | 31  | 33  | 30  | 33  | 29  | 30  |
| Transcript of 36 | 27  | 29  | 27  | 28  | 28  | 28  |
| Linked of 24     | 18  | 18  | 19  | 18  | 18  | 18  |

Scorer check: with each set searched on its own, A reaches 77 of 96, the same as in the [earlier test](../compact-search/RESULTS.md).

## Holdout: 48 new questions

| Group            | Right file, top 5: A | B   | Right file, top 10: A | B   | Key chunk, top 5: A | B   | Key chunk, top 10: A | B      | Gained | Lost |
| ---------------- | -------------------- | --- | --------------------- | --- | ------------------- | --- | -------------------- | ------ | ------ | ---- |
| Transcript of 24 | 24                   | 24  | 24                    | 24  | 19                  | 21  | 20                   | 22     | 3      | 1    |
| Structured of 14 | 14                   | 14  | 14                    | 14  | 14                  | 14  | 14                   | 14     | 0      | 0    |
| Short of 10      | 6                    | 9   | 7                     | 9   | 6                   | 9   | 7                    | 9      | 2      | 0    |
| **All 48**       | 44                   | 47  | 45                    | 47  | 39                  | 44  | 41                   | **45** | 5      | 1    |

| Pass mark, top 10                            | Result                   | Passed |
| -------------------------------------------- | ------------------------ | ------ |
| At least 4 more key chunks than A            | 45 against 41, so 4 more | Yes    |
| At most 2 lost                               | 1 lost                   | Yes    |
| No fewer right files than A                  | 47 against 45            | Yes    |
| At most 300 ms for the slowest question, CPU | 4 ms                     | Yes    |

B needs no new model, so the "prefer B within 1 question" rule had nothing to decide. C to F did not run on the holdout.

## Three questions where they differed

| Question                                                                                                                                           | A                                                   | B                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| "in the customer support pitch doc, if the chat box is installed but hardly anyone writes in, what's the likely cause?"                            | Missed. The right note was 12th                     | Found. The right note was 1st                          |
| "front of house for the autumn play: is there a chair we shouldn't be selling?"                                                                    | Missed. The first note from the right file was 33rd | Found. The right note was 2nd                          |
| "that open source fundraising writeup - how did they suggest selling an OSS product to investors compared with a normal hosted subscription tool?" | Found. The first note from the right chunk was 9th  | **Lost.** The first note from the right chunk was 20th |

In the first two, the question describes the file and the note alone never names it. In the third, every note of that file now carries the same title words, so notes from other parts of the file moved ahead.

## A closer look, after the holdout

These numbers explain the result. They were not in the rules and change nothing.

- **Right passage:** a note from the right chunk may still be about something else. For 39 questions a saved note quotes the answer's own passage. A returned such a note for 30 of them and B for 36, with none lost.
- **Not all passages were new:** 23 of the 48 quotes overlap the quote of a used question. B is 2 ahead on those (23 against 21) and 2 ahead on the other 25 (22 against 20).

## Limits

- **Small numbers.** 5 gained and 1 lost can happen by chance. The [private check](#private-check) on the real library went the other way.
- **The files and notes are not new**, only the questions.
- **Right files were already easy here:** A found 45 of 48. The problem on the real library is the wrong file, so this test could barely show that gain. Two of the three files that A missed were found by B.
- **Titles here are clear**, such as "Decision - insurance". A vague title on a real file would help less, or do harm.
- **Transcripts get a title only.** They have no section headings. Their gain is 2 questions.
- **No hand-written notes.** All 1,212 saved notes come from files, so hand-written notes, which keep only their own text, are untested. They could fall behind notes that have a title.
- Notes that cite several files are untested. The private check uses the title of the first file.
- No AI answered anything. This counts whether a note comes from the right place.
- Times are for embedding one question on this PC, without the database.
- Without a cutoff, nothing here says when a search should return nothing.

## What switching to B would have needed

This is a record only. B is not built.

1. **Embed all 3,701 notes again.** On this PC that took about 12 seconds for 3,701 made-up notes, without the database.
2. **A way to tell old vectors from new ones, which needs a migration.** The table knows a vector by its note, model, revision and pooling. All of these stay the same with B. Old and new vectors must never be searched together.
3. **A new cutoff.** 0.30 was set for notes without a title.
4. **The dream.** Notes from one file share title words, so they look more alike. Its 0.90 merge limit and its brain grouping were tested on note text only. Repair uses the same 0.90. Keeping the old vectors for the dream and using new ones only for search would avoid this, but the table allows one active vector per note today.
5. **Rules for odd cases:** merged notes with several files, hand-written notes, and a file whose title changes.
6. **Every place that embeds a note:** both import paths, corrections, repair and notes added by hand. A merged note copies the vector of one of its originals, so it would carry only that note's title.
7. **The demo** and its saved example searches must be built again, and the **npm package** needs a new version and an upgrade step for existing libraries.

## Private check

Atharva ran it on the real library for the 19 covered questions in `eval/golden.yaml`. The agent saw only these counts.

| A right file in the | A   | B   | Gained | Lost |
| ------------------- | --- | --- | ------ | ---- |
| Top 5               | 10  | 7   | 2      | 5    |
| Top 10              | 12  | 10  | 1      | 3    |

Atharva's rule, set before the check, needed at least 3 gained and at most 1 lost in the top 10. **B failed both parts, so it is not built.** The counts don't show why B did worse there.

[`private.ts`](private.ts) compares A and B on the real library for the covered questions in `eval/golden.yaml`. It only reads, embeds in memory, saves nothing and prints counts. It needs no download, because B uses today's model. Its tests use made-up data.

```powershell
node --env-file=E:/Projects/Engram/.env.local --experimental-transform-types --no-warnings E:/Projects/Engram-better-matching/eval/better-matching/private.ts
```

## Repeat it

Build the files with `source-reading/build.ts` first and set `MODEL_CACHE_DIR`.

```powershell
node --experimental-transform-types eval/better-matching/run.ts tuning
node --experimental-transform-types eval/better-matching/run.ts extra
```

`tuning` repeats the six indexes and `extra` the closer look. `holdout` refuses to run a second time.
