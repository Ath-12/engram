# Better matching: the rules

Written on 2 January 2027 and committed before any index was scored. Results go in [RESULTS.md](RESULTS.md).

**Question:** do 10 notes reach the right place more often with a better embedding model, or when the file title and section heading are embedded together with the note? This is a test only. Production search, the database, the stored embeddings and the dream stay as they are.

## Six indexes

| Model                    | Note text only  | Title, heading and note text |
| ------------------------ | --------------- | ---------------------------- |
| all-MiniLM-L6-v2 (today) | A, the baseline | B                            |
| multilingual-e5-small    | C               | D                            |
| bge-small-en-v1.5        | E               | F                            |

| Model                                                                          | Licence    | Download | Question prefix                                             | Note prefix | Vector from               | Longest input |
| ------------------------------------------------------------------------------ | ---------- | -------- | ----------------------------------------------------------- | ----------- | ------------------------- | ------------- |
| [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2)        | Apache 2.0 | in use   | none                                                        | none        | average of all tokens     | 256           |
| [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) | MIT        | 135 MB   | `query: `                                                   | `passage: ` | average of all tokens     | 512           |
| [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5)             | MIT        | 35 MB    | `Represent this sentence for searching relevant passages: ` | none        | first token, as BAAI says | 512           |

- All three give 384 numbers and run on the pinned Transformers.js 3.8.1 as 8-bit ONNX files. The ONNX copies come from `Xenova` on Hugging Face, which states no licence of its own for the two new ones. [`models.ts`](models.ts) pins the revisions.
- **Title and heading** go on their own lines above the note, cleaned up by the code that imports already use (`distillationContext`): no file extension, no paths, at most 160 characters each. If the text is too long for the model, the heading is left out, then the title. The note is never cut. Hand-written notes would keep only their own text.
- **Ranking** is today's formula: 85% meaning and 15% shared words. Shared words are counted in the note text only. There is no cutoff, because the models score on different scales.

## Data

- **Library:** all 60 files and 1,212 saved notes of [`eval/source-reading`](../source-reading/README.md), searched together.
- **Tuning:** its 96 questions with an answer. They are used data. The other 24 have no answer, so they can't be scored without a cutoff. Many were written by someone who saw the file names, which may flatter B, D and F.
- **Holdout:** 48 new questions about the same files: 24 on transcripts, 14 on structured documents and 10 on short files. At least 12 need one specific detail from a transcript. The files and notes are not new.

## New questions

A fresh Sonnet 5.6 subagent writes them in a folder outside the repository that holds only the source files. The files have neutral names such as `doc-07`, so it can't copy words from a title. Each question has an answer and a quote.

[`questions.ts`](questions.ts) checks the counts, that each quote occurs exactly once and fits in one chunk, and that a question shares at most 4 words in a row with its quote. It reports only IDs and reasons. Nobody reads the questions before the holdout has run.

## Scoring, by code only

- **Right file:** a returned note comes from the file with the quote.
- **Key chunk:** a returned note comes from a chunk that holds the whole quote. This is the main score.
- Used questions marked as needing two places count only when both are reached.
- Both are reported for the top 5 and the top 10, and for each group of questions.

## Choosing one candidate on tuning

Most key chunks in the top 10, then fewest lost against A, most right files in the top 10, most key chunks in the top 5, and then the order B, E, C, F, D. If B is within 1 question of a candidate that needs a new model, B is chosen because it is simpler.

## Pass marks on the holdout, top 10

It runs once. The candidate passes only if all are true:

1. It reaches the key chunk for at least 4 more of the 48 questions than A.
2. It loses at most 2 questions that A found.
3. It doesn't reach fewer right files than A.
4. Embedding the slowest question takes at most 300 ms on this PC's CPU, once the model is loaded.

B also runs on the holdout, as Atharva agreed. If the candidate needs a new model and passes, and B passes too and is within 1 question of it, B wins. B can't rescue a candidate that failed.

[`methods.ts`](methods.ts) holds these rules in code. Even if the candidate passes, nothing is built in this task.
