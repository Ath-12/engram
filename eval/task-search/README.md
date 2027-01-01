# One search or several needs: the rules

Written on 1 January 2027, before any search ran.

**Question:** when a task needs several subjects, does one `search_memory` call with `needs` find the right files for more of them than one search with the whole task?

- **Library:** the saved notes of both sets in [`eval/source-reading`](../source-reading/README.md), searched together. That is 60 files.
- **Tasks:** 12 made-up tasks with 2 or 3 needs each, in [`tasks.json`](tasks.json). Claude wrote each task as a person would ask it and each need as an AI would split it. They were committed before the files or notes were searched for matches. Claude had seen the file names, and a few notes while measuring reply sizes, so **this test is not blind**.
- **Expected files:** added to `tasks.json` in a second commit, by reading the original files, before any search ran. A file counts when it directly states an answer to the need, also when a later file changed the value. Any one of them is enough. There are 31 needs.
- **Methods:** one search with the whole task text, and one `needs` call. Both return 10 notes with the real ranking and the real sharing code.
- **Score:** a need is covered when at least one of the 10 notes comes from one of its expected files.
- **Pass mark:** `needs` covers at least 6 more needs in total and loses at most 1 that the single search covered. Otherwise it does not become the recommended way.
- It runs once. Nothing is changed afterwards to improve the result.
