# Engram handover · 2026-12-27

## Branch state

All four branches started independently from [main at e1816c7](https://github.com/Ath-12/engram/commit/e1816c7f622a02490f69589147402ddbac6c162a), including the large-group split in PR #54. The three quality PRs are drafts. Nothing was merged, published or tagged.

- A · `codex/search-quality` · [PR #55](https://github.com/Ath-12/engram/pull/55) · [e75a5b9](https://github.com/Ath-12/engram/commit/e75a5b98e9ac5f867570f58226173956bb39cda8) · [CI success](https://github.com/Ath-12/engram/actions/runs/52083936147)
- B · `codex/note-quality` · [PR #56](https://github.com/Ath-12/engram/pull/56) · [0500230](https://github.com/Ath-12/engram/commit/05002306a0d0da75245632f722cd8e179e96f984) · [CI success](https://github.com/Ath-12/engram/actions/runs/52085124532)
- C · `codex/dream-quality` · [PR #57](https://github.com/Ath-12/engram/pull/57) · [37509f5](https://github.com/Ath-12/engram/commit/37509f50a400895daee66552925898ba441e2267) · [CI pending](https://github.com/Ath-12/engram/actions/runs/52085881158)
- D · `codex/polish-evidence` · This docs-only branch holds the [four evidence entries](../evidence/EVIDENCE.md), [decisions](DECISIONS.md) and handover. No code branch edits these logs.

The original main checkout stayed in place. The separate worktree is `E:\Projects\Engram-quality`. Each code branch passed lint and the full local suite. B and C also passed disposable PostgreSQL 17 / pgvector storage checks. No migration, database grant, UI or retrieval log change was needed.

## Results and decisions

### A · Search

[Benchmark and comparison](https://github.com/Ath-12/engram/blob/e75a5b98e9ac5f867570f58226173956bb39cda8/eval/SEARCH-QUALITY.md). With 285 notes and 75 questions, higher cosine floors and requiring a lead over the second result could lose correct sources. At 0.50, five correct answers were rejected to get one more unknown right. Stronger lexical matching and rank fusion each lost one hit. Removing near-duplicates removed 57 repeated slots without improving the two accuracy measures. Keep the existing ranking and 0.30 cutoff.

| Split | Source hit@5 | Correctly empty | Incorrectly empty | Mean warm query |
| --- | ---: | ---: | ---: | ---: |
| Tuning baseline | 40/40 | 0/10 | 0/40 | 3.17 ms |
| Held out, unchanged policy | 18/20 | 0/5 | 0/20 | 3.74 ms |

The one held-out run serves as both before and after. Times include local MiniLM query embedding and in-memory ranking, excluding database work. The benchmark has an easy source-hit ceiling and leaves **no-answer accuracy unresolved**. Atharva reported 14/22 covered hits and 0/3 correct empty responses on the real library. Those figures were not remeasured.

### B · Import and distillation

Provider prompts, length rewrites and connected-agent previews receive a title from the display filename stem and an optional heading as untrusted context. Set `ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS=1` before starting the importer or MCP server to suppress identifying metadata. Source text can still contain identifying information. Quote matching uses only the original chunk.

One synthetic response went from nine accepted entries to three substantive notes. The forced-overlap test went from four notes to one with both references. Deduplication requires identical text and source bytes. No historical notes were rewritten. Existing chunk boundaries and token accounting passed. Standalone clutter checks are deliberately narrow and fake providers cannot establish how often real notes name the subject correctly.

### C · Dream

Reserve 24 of the shared 120 attempts for labels when at least ten original notes are in Inbox or automatic brains. With heavy retries, first-run names increased from 1/2 to 2/2. The price was 10 deferred pairs instead of 2. A second run finished them, then a third used zero attempts. Failed refreshes reuse safe matched names without recording a successful cache key. Lists hide automatic brains with zero searchable notes. Explicit ID lookups still work.

[Grouping method and results](https://github.com/Ath-12/engram/blob/37509f50a400895daee66552925898ba441e2267/workers/dream/README.md#synthetic-grouping-check). All six rows matched before and after. With 20, 200 and 3,500 notes, respectively, Inbox held 0, 0 and 119. Largest groups held 10, 20 and 50. After 5% growth, 20/20, 188/200 and 3,346/3,381 previously grouped notes kept their brain IDs. No group mixed broad synthetic topics. Repeated subject names simplify separation, and 209 groups for 14 topics may be too granular. Keep the existing algorithm pending evidence from realistic sources.

## Exact next task for Atharva

Review drafts #55–57 independently and record judgement. Before accepting a real-library improvement, use an isolated copy under your control and record the tested SHA for each comparison.

1. Repeat the frozen evaluation on unchanged library inputs. Compare covered hits, correct empty responses, false rejections and actual answers at their citations. Preserve the golden set. The normal evaluation appends results, so keep private worksheets and source details out of commits.
2. Compare a fresh Markdown import and transcript with known headings and a long passage. Check named subjects, exact quote spans, conditions, numbers, clutter and repeated evidence. Test both neutral and ordinary modes. Reusing a published version can bypass distillation.
3. On the same library copy, compare names, deferred pairs, Inbox, largest groups and unrelated neighbors before and after dream. Run again to check backlog progress, ID retention and label reuse. Confirm prior empty groups remain addressable by ID.

Only synthetic data, fake providers and local embeddings were used here. No private configuration, real library, hosted database or live model provider was used. The [previous handover](https://github.com/Ath-12/engram/blob/e1816c7f622a02490f69589147402ddbac6c162a/docs/HANDOVER.md) is historical.
