# Reading the source: frozen protocol

Frozen on 1 January 2027, before any method ran. Results are in [RESULTS.md](RESULTS.md) once the test is finished.

**Question:** does it help an AI to open the original text, read a section tree, or follow links between notes, and is that worth the tokens?

## Files

Two sets, tuning and holdout, with different subjects. Each has 30 files and about 45,000 tokens:

- 3 structured documents with their headings and 3 flat transcripts made from other documents. [sources.json](sources.json) holds the pinned links, licences and hashes. The text stays out of Git. `build.ts` downloads it, checks the hashes and removes headings and markup from the transcripts. It adds a timestamp at the first sentence end after every 150 words.
- 24 short made-up files of one fictional team.

## Notes

Production chunker, prompt, quote check and note limits. Fresh Haiku 5.5 subagents take the place of the import model. A packet holds about 12,000 source tokens of separate chunk requests. Each failed quote gets one second try with the production retry prompt. Nothing else is repaired. Counts are in `notes.json`.

## Questions

60 per set: 18 on structured documents, 18 on transcripts (6 of each need two places), 12 linked and 12 without an answer. A fresh Sonnet 5.6 subagent wrote them from the originals. A second one checked them, and its repairs are listed in `question-review.json`. Code checks that each quote occurs exactly once in its file.

## Methods

Every returned note or passage also carries its file name, as it does in the real search result.

| Code | Method | Tokens counted |
| --- | --- | --- |
| A5, A20 | Best 5 or 20 notes with the production model, 0.30 cutoff and ranking | Notes |
| B | A5, plus the original text around the quotes of the best 2 notes from different places, at most 300 tokens each | Notes and text |
| C | Best 3 notes and best 3 passages of about 180 tokens | Notes and passages |
| D | An AI reads the file list, picks up to 3 files, reads their trees and opens up to 2 sections | List, trees and sections |
| E | C's ranking picks 3 files. An AI reads their trees and opens up to 2 sections | Trees and sections |
| G | A5, plus up to 5 notes linked to them | Notes |
| P | PageIndex 0.8.13 on the structured documents, one set only | Pages it opened, and its own usage report |

- A section runs to the next heading of the same or a higher level, so it includes its subsections. Opened sections stop at 1,500 tokens. Transcript sections join neighbouring chunks up to about 1,200 tokens, and a subagent gives each a title.
- Tokens use `o200k_base`. Questions, fixed instructions and the AI's own output are left out for every method. Trees, links and notes are preparation and are reported once.
- Search is exact and in memory, so times exclude the database.
- Sonnet 5.6 makes every choice and grade. It works in a folder outside the repository. A script checks its tool calls, and a step that read anything else is repeated.

## Grading

The grader sees the question, the key fact and the returned texts in a shuffled order without method names. Equal texts are graded once. File lists and trees are not shown, because they are not answers. A text is:

- **found** if it clearly states the whole key fact
- **partly** if only some of it is there
- **not found** if none of it is there
- **contradicts** if it states something different as the answer. An older value next to the right one is not a contradiction when the text makes clear which one answers the question.

Only "found" counts. Code also looks for the key quotes in returned original text and lists each disagreement.

For the final answers, a subagent sees only the returned text. **Right** gives the whole key fact. **Wrong** states something false. An answer that is true but incomplete, or "Not in the files", is **missed**. Any other answer to a question without an answer is wrong.

## Pass marks

[gates.ts](gates.ts) holds the marks and the tie-break. On holdout the candidate must meet all of them:

1. At least 5 more of the 48 answers than A5.
2. At least 2 more than A20.
3. At most 2 answers lost that A5 found.
4. No more wrong final answers than A5 over all 60 questions.
5. At most 1,500 tokens per question on average.

**Early stop, agreed with Atharva before the test:** holdout runs only if B, C, D or E finds at least 3 more answers than A5 on tuning. Otherwise G and P finish on tuning.

G is worth a bigger test only with at least 3 more linked answers than A5, at most 1 other answer lost and fewer than 1,000 tokens on average.
