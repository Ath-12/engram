# Codex evidence

Engram was built with Codex up to the contest submission. From 30 December, development continues on a separate branch with other AI agents as well.

The contest is over. Since 1 January 2027 this is a short log of finished work. Older entries keep their original form.

## Historical trailer reconciliation

The corrected historical credits are retained. [PR #9](https://github.com/Ath-12/engram/pull/9) recorded five maintainer-confirmed credit corrections and [PR #32](https://github.com/Ath-12/engram/pull/32) normalized five model credits and recorded seven supplied judgements. Where original trailers were generic or unavailable, the affected entries identify the original values separately. The following trailer-less commits are manual maintainer evidence edits, as confirmed for this reconciliation: [c3472c2](https://github.com/Ath-12/engram/commit/c3472c2) ([PR #36](https://github.com/Ath-12/engram/pull/36)) · [fdde58f](https://github.com/Ath-12/engram/commit/fdde58f) ([PR #38](https://github.com/Ath-12/engram/pull/38)) · [4d64ecb](https://github.com/Ath-12/engram/commit/4d64ecb) ([PR #39](https://github.com/Ath-12/engram/pull/39)) · [b311796](https://github.com/Ath-12/engram/commit/b311796) ([PR #40](https://github.com/Ath-12/engram/pull/40)) · [675815e](https://github.com/Ath-12/engram/commit/675815e) ([PR #41](https://github.com/Ath-12/engram/pull/41)) · [74ef693](https://github.com/Ath-12/engram/commit/74ef693) ([PR #42](https://github.com/Ath-12/engram/pull/42)).

## Entry template

- Date:
- What was done:
- Result:
- Pull request:

## 2026-12-04 — Repository setup

- Date: 2026-12-04
- Stage: Plan
- Title: Set up the Engram repository
- Model / effort: gpt-6.2-sol / medium
- Why: The scaffold was specified in detail. Medium effort suited checking the exact instructions, Git state, and ignore rules.
- Codex features used: Workspace file editing, PowerShell and Git commands, and the GitHub connector for repository metadata.
- What was asked: Initialize the public repository, create and publish the scaffold, record Atharva’s exact judgement and screenshot, and close the session with an updated handover and decisions log.
- What was produced: The repository scaffold, contribution templates, setup screenshot and judgement, decisions log, and a handover pointing to P1. Checked Git ignore behavior, staged whitespace, and the evidence link. The pnpm test and lint commands had no project scripts to run.
- Commits / PR: [Initial setup commit](https://github.com/Ath-12/engram/commit/4bdfc6d6cd0af4e00f3b2f7bfd1b9af93bfdd5ac), [judgement and screenshot commit](https://github.com/Ath-12/engram/commit/051eafaea08a97400a83514f5860e7c15083c554), [PR #1](https://github.com/Ath-12/engram/pull/1), and [session closeout](https://github.com/Ath-12/engram/commit/8f254e3); [PR #2](https://github.com/Ath-12/engram/pull/2).
- My judgement: Checked the file tree on GitHub; every item from the prompt is there and the commit has its trailers. Changed nothing.
- Screenshot: [Repository setup screenshot](screenshots/2026-12-04_plan_repo-setup.png)

## 2026-12-04 — Engram problem and user stories

- Date: 2026-12-04
- Stage: Understand
- Title: Define Engram's problem, user stories, and glossary
- Model / effort: gpt-6.2-sol / high
- Original trailer record: `dba18e6` recorded gpt-6 / unavailable; PR #9 later recorded the confirmed credit above.
- Why: the user stories define the requirements for the whole project, so a wrong story would cost days.
- Codex features used: Workspace editing, primary-source web research, PowerShell document checks, Git commands, and the GitHub connector for branch and PR metadata.
- What was asked: Describe the first user's problem and Engram's overlap with existing tools, write testable user stories and a glossary, document hosted and local-only configurations, and update the PR judgement rule.
- What was produced: Three documents with ten user stories, 31 acceptance criteria, and 70 glossary definitions. The documents explain hosted data flow and mark local-only as a configuration to test later. AGENTS.md now requires copying Atharva's thread judgement word for word into the PR and evidence. Checked the story format, glossary sentences, and local links. No test/lint configured yet.
- Commits / PR: `docs: define Engram's problem and user stories` on `codex/engram-understand` · [PR #3](https://github.com/Ath-12/engram/pull/3)
- My judgement: The problem is framed narrowly around my real workflow (re-explaining context across Claude Projects and agents), and the competitor comparison is honest. I asked for two changes: token savings now report two baselines (whole library and the searched brain's sources), so the number can't be called rigged, and every build reports recall@5 so savings are checked against answer quality. I also added stories 11 and 12 (retire sources without deleting them, and explain why each note was returned) because stale and silently deleted memories are the top complaints about agent memory. I dropped the AutoDream claim because I couldn't find a primary source for it.
- Screenshot: [Understand clarifying questions](screenshots/2026-12-04_understand_clarifying-questions.png)

## 2026-12-05 — Refine Engram retrieval requirements

- Date: 2026-12-05
- Stage: Understand
- Title: Refine token comparisons, retrieval checks, and source retirement
- Model / effort: gpt-6.2-sol / high
- Original trailer record: `5f51e0b` recorded gpt-6 / unavailable; PR #9 later recorded the confirmed credit above.
- Why: The pre-PR review asked for clearer comparisons, a build-level retrieval quality measure, and visibility into source retirement and retrieval decisions.
- Codex features used: Workspace editing, PowerShell document checks, and Git commands.
- What was asked: Add two token baselines, report recall@5 against the P4 golden evaluation set on every build, add source retirement and result explanation stories, verify or remove the AutoDream claim, and update the glossary in a new commit.
- What was produced: The revised documentation has 12 stories, 39 acceptance criteria, and 76 glossary definitions. The token example compares the same retrieval against both baselines. Removed the AutoDream claim and kept the linked Claude Managed Agents example. Checked story structure, glossary definitions, and both token calculations. No test/lint configured yet.
- Commits / PR: `docs: refine Engram retrieval requirements` on `codex/engram-understand` · [PR #3](https://github.com/Ath-12/engram/pull/3)
- My judgement: No separate human check recorded; the requirements were later tested by the golden evaluation set and the search review.
- Screenshot:

## 2026-12-05 — Inventory sample data and measure the whole-library baseline

- Date: 2026-12-05
- Stage: Understand
- Title: Measure the sample corpus and recommend a starting chunk size
- Model / effort: gpt-6.2-sol / medium
- Original trailer record: `4d1a8b9` recorded gpt-6 / unavailable; PR #9 and the inventory screenshot support the corrected credit above.
- Why: analysis with a clear, checkable output.
- Codex features used: Workspace editing, local Node and PowerShell checks, and Git commands.
- What was asked: Inventory the private sample directory locally, report sizes and topic guesses with neutral IDs, set the whole-library baseline, and update the handover.
- What was produced: A local inventory script and public report for 16 files totaling 297,521 tokens using `o200k_base`, plus a chunk-size recommendation and P2 handover. Verified recursion, Unicode counting, tokenizer output, and the topic sampling rule on synthetic files. Reconciled all public rows and verified that the report contains no real filenames. No project test/lint configured yet.
- Commits / PR: `docs: inventory Engram sample data` on `codex/engram-data-inventory` · [PR #4](https://github.com/Ath-12/engram/pull/4)
- My judgement: The baseline is real: 16 of my own files come to 297,521 tokens, more than many models' context windows, so dumping everything isn't just expensive, it's impossible. This number is the denominator for Engram's token meter. I asked for neutral file ids because the repo is public. The 600-token chunks with an 800 cap are a starting point that the P4 golden set will confirm or change.
- Screenshot: [Understand token baseline](screenshots/2026-12-05_understand_token-baseline.png)

## 2026-12-05 — Design Engram architecture and milestones

- Date: 2026-12-05
- Stage: Plan
- Title: Design Engram architecture and milestones
- Model / effort: gpt-6.2-astra / xhigh for architecture design, gpt-6.2-sol / high for the approved write-up
- Original trailer record: `ffffb11` recorded gpt-6.2-sol / unavailable; `ef9ccda` recorded gpt-6.2-sol / high for closeout. PR #5 describes the Astra design and Sol write-up separately.
- Why: Agree on how Engram will ingest, maintain, and retrieve source-linked notes, and define the Core and Signature releases before implementation.
- Codex features used: Plan Mode, structured design questions, source verification, workspace editing, local documentation checks, and Git.
- What was asked: Record the approved architecture, three ADRs, milestone backlog and cut lines, and decisions on the private dashboard, public demo data, and source retirement. Make one local commit.
- What was produced: [Architecture](../docs/ARCHITECTURE.md), [backlog](../docs/BACKLOG.md), three ADRs, and three dated [decisions](../docs/DECISIONS.md). Parsed the Mermaid flowchart, checked relative links and anchors, traced all 12 stories to the design and backlog, verified all five MCP contracts, and checked both proof examples plus zero and negative savings cases. `pnpm test` reported `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND`. `pnpm lint` reported `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` because `lint` was unavailable. The scaffold task adds both project commands.
- Commits / PR: [Architecture commit](https://github.com/Ath-12/engram/commit/ffffb118b76c2f39b8a7e54ad7dadff4cbf06ce1) · [closeout](https://github.com/Ath-12/engram/commit/ef9ccda) · [PR #5](https://github.com/Ath-12/engram/pull/5).
- My judgement: Astra at xhigh designed the architecture because the schema and MCP contract are expensive to change later. I challenged the first plan: 23 PRs had no milestone cut lines, no public demo, and duplicated my P4/P5 tasks, so Codex added Core/Signature/Stretch tags, a drop order, and a synthetic-only judge demo. I chose to keep independently supported originals when a source is retired, and a local-first dashboard for privacy. I switched to Sol high to write the approved plan up, since that was transcription, not design.
- Screenshot: [Architecture plan](screenshots/2026-12-05_plan_architecture.png) · [Milestone backlog revision](screenshots/2026-12-05_plan_backlog-revision.png)

## 2026-12-06 — Plan the Engram golden evaluation set

- Date: 2026-12-06
- Stage: Plan
- Title: Freeze the P4 corpus and record the golden retrieval queries
- Model / effort: gpt-6.2-sol / high
- Original trailer record: `713443c` recorded gpt-6.2-sol / unavailable; PR #9 later recorded the confirmed credit above.
- Why: a sloppy golden set gives a misleading score all month.
- Codex features used: Local source verification, workspace editing, Node tests, and Git.
- What was asked: Verify and revise 30 queries against private local sources, include three on-topic empty cases, freeze the inventory by neutral ID, explain recall@5 and MRR, add a loader stub, update the handover and decisions, then finish the pure scorer and open the P4 PR.
- What was produced: [Golden set](../eval/golden.yaml), [evaluation guide](../eval/README.md), [runner stub](../eval/run.ts), [standalone scorer](../eval/score.ts), and [P4 snapshot](../docs/DATA.md). The snapshot records 16 SHA-256 digests and 303,623 `o200k_base` tokens. The four Node tests passed. The fake result lists give mean recall@5 of 0.5 and MRR of 5/12. The negative passes with zero results and fails if a note is returned. Project `pnpm test` and `pnpm lint` remain unavailable until P5 adds the workspace manifest and lint command.
- Commits / PR: `test(eval): add the P4 golden retrieval set` on `codex/engram-golden-set` · [PR #6](https://github.com/Ath-12/engram/pull/6)
- My judgement: Codex first proposed facts guessed from topic labels, so I had it check every one against my real files: of 27 positives, 22 were replaced, 4 corrected, 1 confirmed. I had Codex replace fake negatives with on-topic questions my corpus can't answer, so they test the cutoff. My files had grown since P2, so I had Codex freeze the corpus with hashes: the baseline is now 303,623 tokens, and scores and savings describe the same bytes.
- Screenshot:

## 2026-12-06 — Scaffold the Engram monorepo

- Date: 2026-12-06
- Stage: Build
- Title: Scaffold the Engram monorepo (P5 / T01)
- Model / effort: gpt-6.2-sol / high
- Original trailer record: `744e942` recorded GPT-6 / unavailable; `4465d75` recorded gpt-6.2-sol / high for judgement evidence. The PR description records the build model and effort above.
- Why: Establish reproducible local setup and pull-request checks for the TypeScript packages, dashboard, evaluation, and Python worker.
- Codex features used: Plan approval, workspace editing, PowerShell and Git, primary documentation lookup, and clean-checkout verification.
- What was asked: Scaffold the architecture's workspaces, pin Node, pnpm, and Python, commit the lockfile, add the root commands and PR CI, and verify that local environment files, virtual environments, and private source paths stay untracked.
- What was produced: A pinned pnpm workspace, Next.js App Router scaffold, Python worker test environment, strict TypeScript and formatting checks, Vitest and pytest tests, [setup commands](../AGENTS.md#commands-update-this-section-as-the-project-grows), and a [pull-request workflow](../.github/workflows/ci.yml). A clean Windows checkout passed frozen install, lint, seven Vitest tests, one pytest test, the eval fixture loader, and a production web build. The Git check rejected force-tracked synthetic examples for environment, virtual environment, and private source paths. The real corpus stayed outside the checks. The first hosted run exposed a runner-image mismatch. CI now uses Ubuntu 24.04, which ships the pinned Python build.
- Commits / PR: `chore: scaffold the Engram monorepo` on `codex/engram-scaffold`. [PR #7](https://github.com/Ath-12/engram/pull/7).
- My judgement: I approved the scaffold but added guardrails: pinned Node/pnpm/Python with a committed lockfile so CI and my machine match, CI that needs no secrets and never touches my real corpus, and a git check that .env.local, .venv and private sources can't be committed. The golden-set scorer now runs inside the workspace, so from here every PR is checked by real lint and tests. I used Sol high because this was standard setup, not design.
- Screenshot:

## 2026-12-07 — Add portable Postgres storage

- Date: 2026-12-07
- Stage: Build
- Title: Add portable Postgres storage (P6 / T03)
- Model / effort: gpt-6.2-sol / xhigh for the plan, gpt-6.2-sol / high for the build
- Original trailer record: `20b7257` recorded GPT-6 / unavailable; PR #9 later recorded the confirmed plan and build credits above.
- Why: the schema is expensive to change later, so the plan got extra reasoning and the approved build didn't need it.
- Codex features used: Plan approval, workspace editing, PowerShell and Git, primary documentation lookup, and disposable Docker integration tests.
- What was asked: Build committed Postgres and pgvector migrations with least-privilege app grants and an owner-only checksum ledger. Verify active-vector updates and migration behavior with synthetic data, keep CI secret-free, and show the local commit before pushing.
- What was produced: [Storage schema, grants, and setup guide](../db/README.md), a transactional migration runner, and the PR CI storage step. Confirmed Docker Desktop's data image on E: before running the disposable PostgreSQL 17 fixture. `pnpm test:storage` passed concurrent and repeat apply, checksum drift and missing-file rejection, rollback, exact cosine search, provenance and dimension checks, and app role permissions including atomic active-vector switches. `pnpm lint`, `pnpm test`, and the Git ignore check passed. The fixture was removed after testing. Hosted CI and Neon apply are pending.
- Commits / PR: `feat(storage): add portable Postgres migrations` on `codex/engram-storage`. Planned PR title `P6 · Storage` · [PR #8](https://github.com/Ath-12/engram/pull/8)
- Reconciliation follow-up (2026-12-20): PR #8 merged on December 7 (India time) and its final-head [CI run #3](https://github.com/Ath-12/engram/actions/runs/47709101326) passed. The subsequent [hosted storage migrations entry](#2026-12-09--hosted-storage-migrations) records application of 0001 and 0002 to Neon.
- My judgement: I approved the storage plan but added four guardrails: a least-privilege UPDATE on embeddings.is_active so re-embedding works without letting the app edit vectors, a checksummed migration ledger so no file is applied twice or silently edited, Docker kept on E:, and no Neon access in this task. Tests use only a disposable Postgres 17 + pgvector fixture with synthetic data.
- Screenshot:

## 2026-12-08 — Refresh the P6 handover and evidence

- Date: 2026-12-08
- Stage: Plan
- Title: Refresh the P6 handover and evidence (P6b)
- Model / effort: gpt-6.2-sol / xhigh
- Why: Record the verified state of main and the order of the next build tasks, and credit the confirmed model and effort for each earlier task.
- Codex features used: Plan approval, GitHub metadata verification, workspace editing, local tests, and an aggregate corpus check of the separate T04 commit.
- What was asked: Refresh the handover after P6, record missing decisions, correct five evidence entries from Atharva's values, and verify T04 corpus totals and CI coverage before publication.
- What was produced: An updated [handover](../docs/HANDOVER.md), [decision log](../docs/DECISIONS.md), and corrected evidence. The separate T04 check reproduced the frozen 303,623-token baseline. The dense emoji spot check ran locally outside Vitest.
- Commits / PR: [Handover commit](https://github.com/Ath-12/engram/commit/f468e5c88e9bc16e128526999e7295f513dbd71d) · [PR #9](https://github.com/Ath-12/engram/pull/9).
- My judgement: Documentation-only refresh. No separate human check recorded.
- Screenshot:

## 2026-12-08 — Add corpus ingest and chunking

- Date: 2026-12-08
- Stage: Build
- Title: Add corpus ingest and chunking (P7 / T04)
- Model / effort: gpt-6.2-sol / xhigh
- Why: Token counts are the denominator of the proof meter, so a miscount would corrupt every later savings figure.
- Codex features used: Plan approval, local aggregate timestamp inspection, workspace editing, PowerShell and Git, synthetic tests, and diff review.
- What was asked: Prepare UTF-8 Markdown and text with exact original token counts, bounded chunks, reproducible source versions, byte locators, and fingerprints. Cover every observed timestamp format with a synthetic test and distinguish Setext headings from horizontal rules.
- What was produced: [File and byte ingest](../packages/core/src/source.ts), [chunking](../packages/core/src/chunk.ts), and [synthetic tests](../packages/core/src/source.test.ts). The local corpus scan produced timestamp pattern counts. All test fixtures were synthetic. Diff review removed redundant whole-source encodes and tuned boundary probes for dense Unicode. Lint and tests passed, increasing the suite from 7 Vitest tests and 1 pytest test to 45 Vitest tests and 1 pytest test.
- Commits / PR: [Corpus ingest and chunking](https://github.com/Ath-12/engram/commit/7598cb4) · [PR #10](https://github.com/Ath-12/engram/pull/10) · [PR #11](https://github.com/Ath-12/engram/pull/11) (judgement and screenshot).
- My judgement: I had Codex run the chunker on my 16 real files: 303,623 tokens, matching the frozen baseline, 601 chunks. I asked for the timestamp scan and the full timing check before pushing.
- Screenshot: [Chunker corpus check](screenshots/2026-12-08_build_chunker-corpus-check.png)

## 2026-12-08 — Add the LLM provider switch

- Date: 2026-12-08
- Stage: Build
- Title: Add the LLM provider switch (P8 / T05)
- Model / effort: gpt-6.2-sol / high
- Why: Distillation and later dream checks need one provider interface with predictable retry behavior and a local-only profile that blocks external calls.
- Codex features used: Plan approval, GitHub main verification, workspace editing, PowerShell and Git, and guarded loopback HTTP tests.
- What was asked: Configure OpenAI-compatible providers and their order from the environment. Serialize Groq requests, honor `Retry-After`, bound retries and waiting, and use fallback for transient failures. Fail fast on HTTP 400, 401, 403, and 404. Block external endpoints in local-only mode and log only provider, status, and timing. Show the local commit before pushing.
- What was produced: [Provider interface](../packages/core/src/provider.ts), [environment template](../.env.example), and [28 provider tests](../packages/core/src/provider.test.ts). The adapter allows two retries per provider and defaults to a 30-second cumulative retry-wait budget. Tests verified the four fail-fast codes, retry and fallback, cooldown, local-only refusal, and redaction using guarded loopback fixtures with synthetic data. `pnpm lint` and `pnpm test` passed, with 73 Vitest tests and one pytest test. The checks used no external provider or Neon credentials.
- Commits / PR: `feat(core): add LLM provider switch` on `codex/engram-provider` · [PR #12](https://github.com/Ath-12/engram/pull/12)
- My judgement: I approved the plan with a fail-fast rule for bad requests and credentials and a cap on total retry waiting, so a wrong key stops at once.
- Screenshot: [Provider smoke screenshot 1](screenshots/2026-12-08_build_provider-smoke-1.png) · [Provider smoke screenshot 2](screenshots/2026-12-08_build_provider-smoke-2.png)

## 2026-12-09 — Run the LLM provider smoke check

- Date: 2026-12-09
- Stage: Build
- Title: Add and run the local LLM smoke command (P8 / T05)
- Model / effort: gpt-6.2-sol / high
- Why: Check the real Groq and Ollama configurations with a tiny synthetic prompt before publishing the provider switch.
- Codex features used: Plan approval, workspace editing, PowerShell and Git, a guarded loopback test, and three local smoke scenarios.
- What was asked: Add `pnpm llm:smoke`, load `.env.local` with per-run overrides, refuse CI, and report only provider, model, status, timing, and validation. Assert the observer's exact five fields. Check normal Groq, Ollama alone, and a one-run invalid Groq key with Ollama configured as fallback.
- What was produced: [Local smoke command](../scripts/llm-smoke.mts) and an exact-field observer test. Groq returned HTTP 200 with validation passing in 760 ms. Ollama returned HTTP 200 with validation passing in 2,225 ms on the recheck after the local daemon was ready. The invalid key returned `auth` from Groq in 248 ms with exit code 1 and no fallback. The Ollama daemon used the existing E: cache with cloud disabled. The CI guard refused execution. `pnpm lint` and `pnpm test` passed with 74 Vitest tests and one pytest test.
- Commits / PR: Amended `feat(core): add LLM provider switch` on `codex/engram-provider` · [PR #12](https://github.com/Ath-12/engram/pull/12)
- My judgement: No separate human check recorded; the provider switch was reviewed in the next entry.
- Screenshot:

## 2026-12-09 — Review the LLM provider switch

- Date: 2026-12-09
- Stage: Review
- Title: Review the LLM provider switch (P8 / T05)
- Model / effort: GPT-6.2 Sol / effort not recorded
- Original trailer record: The review screenshot displays GPT-6.2 Sol High; `567cb1e` records gpt-6.2-sol / high for the fix, and `dc63acb` records gpt-6.2-sol / low for the screenshot attachment. The review credit above is retained.
- Why: Check that provider fallback preserves retry limits and the local-only profile before distillation depends on the adapter.
- Codex features used: Git and GitHub Actions inspection, synthetic IPv4 and IPv6 loopback checks, and in-memory Vitest mutations.
- What was asked: Review PR #12 against main. Verify every T05 acceptance check, retry behavior, concurrency, loopback routing, diagnostics, configuration, CI, and Windows paths. Leave the implementation untouched.
- What was produced: Verified all 29 provider tests, all 74 workspace Vitest tests, one pytest test, lint, the private-path check, and hosted CI on the reviewed head. Five in-memory mutations triggered their corresponding test failures. Found that Node HTTP diagnostics expose the authorization header, configuration permits cleartext remote endpoints, queued cooldown can exceed a generation's retry budget, and the adapter ignores `Retry-After` on HTTP 503. Reported these and the remaining edge cases in the review.
- Commits / PR: [PR #12](https://github.com/Ath-12/engram/pull/12), head `d8407b4`, compared with `main` at `cdfe86e`. [Hosted CI](https://github.com/Ath-12/engram/actions/runs/48141138495)
- Fixed: Kept bearer tokens out of Node HTTP diagnostics, required HTTPS for remote providers, counted queue waits against the retry budget, validated and capped `Retry-After` for `429` and `503`, isolated observer errors, capped successful response bodies, added an IPv6 loopback test, and refreshed the handover baseline.
- Reconciliation follow-up (2026-12-20): The credential exposure was reproduced with a synthetic authorization key in guarded tests. The evidence demonstrates the vulnerability. No real provider key exposure is shown.
- My judgement: I approved a real smoke check that Codex ran against Groq and my local Mistral. A wrong key failed fast instead of silently falling back.
  The review thread found my API key leaking through Node's HTTP debug logs and a plaintext-HTTP path for remote providers; I had both fixed with regression tests before merging.
- Screenshot: [Provider key leak review](screenshots/2026-12-09_review_provider-key-leak.png)

## 2026-12-09 — Distil notes with citations

- Date: 2026-12-09
- Stage: Build
- Title: Distillation with citations (P9 / T06)
- Model / effort: gpt-6.2-sol / high
- Why: Reusable notes need to keep the conditions that affect their meaning and point to a verifiable passage in the source.
- Codex features used: Plan approval and revision, GitHub main verification, workspace editing, PowerShell and Git, fake-provider tests, and a live synthetic smoke run.
- What was asked: Distil chunks through T05 using a versioned prompt. Validate quotes and derive citations from trusted metadata. Keep valid notes in mixed responses, flag dropped entries with reasons, and tolerate abbreviations in the sentence count. Add a manual synthetic smoke command with Ollama timeout guidance and show the local commit before pushing.
- What was produced: [Core distillation](../packages/core/src/distil.ts), [fake-provider tests](../packages/core/src/distil.test.ts), and a [manual smoke command](../scripts/distil-smoke.mts) for the [synthetic sales call](../eval/fixtures/synthetic-sales-call.txt). Lint and tests passed with 123 Vitest tests and one pytest test. The live run returned two cited notes from Groq and retained the first-time outreach qualification and the caveat about existing accounts. A fake Ollama timeout verified the warm-up hint. The new automated tests used no network, credentials, or Neon.
- Commits / PR: [T06 build](https://github.com/Ath-12/engram/commit/2d4d5e5e8d67da4ab27b25211b877e3094313ef1), [judgement](https://github.com/Ath-12/engram/commit/f7124cae9d8a3acce4045d0b6eb0b4b97db3ba6c), [screenshot](https://github.com/Ath-12/engram/commit/b4b1ad06905c18fe51a3edc7dcbf5d945f978463), [merged PR #13](https://github.com/Ath-12/engram/pull/13), and [passing CI on the final head](https://github.com/Ath-12/engram/actions/runs/48227222638) · [PR #14](https://github.com/Ath-12/engram/pull/14)
- My judgement: Checked: ran `pnpm distil:smoke` on the synthetic sales call. Groq returned 2 notes, each with a word-for-word source quote and prompt version distillation-v1, and the "first-time outreach" condition survived. I changed Codex's plan to keep valid notes and flag only the bad ones, because rejecting a whole response for one bad quote wastes Groq's 200k-token daily limit. Still open: tested on one synthetic transcript only, so quality on real calls is unknown until T08.
- Screenshot: [P9 distillation smoke](screenshots/2026-12-09%20codex-engram-distillation.png)

## 2026-12-09 — Hosted storage migrations

- Date: 2026-12-09
- Stage: Build
- Title: Apply and verify Engram storage migrations
- Model / effort: GPT-6.2 Sol / effort not recorded
- Original trailer record: The evidence-recording commit `a85f203` has GPT-6 / not reported. PR #32 subsequently normalized the model credit.
- Why: Apply the committed storage schema to the configured database using the documented bootstrap and owner migration path.
- Codex features used: PowerShell prerequisite checks, the pnpm migration runner, and read-only PostgreSQL checks.
- What was asked: Bootstrap as required, apply migrations using the direct URL from .env.local, and verify the schema and filename/hash ledger without exposing credentials or caching on C:.
- What was produced: After Atharva configured the app credential, ran pnpm db:migrate against the direct owner connection. Applied 0001_storage.sql and 0002_app_grants.sql. Verified the engram schema and both SHA-256 ledger rows. A read-only check on the pooled app connection confirmed engram_app could log in and lacked schema CREATE and database CREATE and TEMP privileges.
- Commits / PR: [PR #8](https://github.com/Ath-12/engram/pull/8) (migration implementation) · [evidence recording commit](https://github.com/Ath-12/engram/commit/a85f203) · [PR #17](https://github.com/Ath-12/engram/pull/17).
- My judgement: I created the Neon project and applied db/bootstrap.sql as the owner myself; the migrations were then applied through pnpm db:migrate.
- Screenshot:

## 2026-12-09 — Local TypeScript embeddings (T07)

- Date: 2026-12-09
- Stage: Build
- Title: Local TypeScript embeddings
- Model / effort: gpt-6.2-sol / high
- Why: Reject oversized input before inference so an embedding cannot silently drop a qualification, and produce unit vectors compatible with the existing pgvector column.
- Codex features used: GitHub metadata verification, workspace editing, fake-provider and fake-runtime tests, and local tokenizer and ONNX verification.
- What was asked: Pin quantized MiniLM, limit caches to E:, enforce the 256-piece budget including special tokens, and re-distil oversized generated notes once with their evidence and qualifications preserved.
- What was produced: The Node embedder and T06 rewrite adapter passed lint, 144 Vitest tests, and one pytest test. The separate test:embeddings command downloaded the pinned public model without a token and verified the 256/257-piece boundary, both qualifier-loss cases, and repeatable normalized 384-component vectors. CI runs the unit tests. The real-model test runs locally. No Neon access was needed.
- Commits / PR: T07 build commit on codex/engram-embeddings · [PR #15](https://github.com/Ath-12/engram/pull/15)
- My judgement: Checked: I ran pnpm test:embeddings myself. It first failed because MODEL_CACHE_DIR was not set, which showed the guard refuses to fall back to C: instead of silently downloading there; after I set an E: folder it passed in 6.8 s. I asked Codex to make the 257-piece test prove the final qualifier sits beyond token 256, so truncation would really have lost it, and to point every Hugging Face cache variable at E:. Still open: the real-model test reads the shell environment, not .env.local; CI runs only the fake-based tests; and repeat-vector equality is verified on this CPU only.
- Screenshot: [Local model test](screenshots/test%20embeddings.png)

## 2026-12-10 — Resumable ingest and manual notes (T08)

- Date: 2026-12-10
- Stage: Build
- Title: Resumable ingest and manual notes
- Model / effort: gpt-6.2-astra / high
- Why: Preserve completed work across provider outages and crashes while making a source searchable only after its accepted notes and vectors are ready.
- Codex features used: Source inspection, Git stash and branch verification, TypeScript implementation, fake-provider tests, and a disposable Postgres and pgvector fixture.
- What was asked: Connect T04, T06, T07 and T03, use short claims outside model calls, publish to Inbox atomically, support manual notes, and report import destinations and counts.
- What was produced: An ingest CLI and core APIs using the app connection. A terminated worker left two of four chunks checkpointed. A fresh invocation processed only the last two after lease expiry. An independent client could lock the rows during inference and returned processing without generating a second time. Publication rollback, duplicate replay, independent files, review flags, local warm-up, manual request replay and the 256/257 boundary passed. Local verification passed with `pnpm lint`, `pnpm test` (151 Vitest tests and one pytest test), and `pnpm test:storage`. Migration 0003 was applied to the disposable fixture. Apply it to Neon with `pnpm db:migrate` after merge.
- Commits / PR: [Build commit](https://github.com/Ath-12/engram/commit/5a40f956d52a36d2753208bf8b41e01cd7caf0d9) · [PR #16](https://github.com/Ath-12/engram/pull/16)
- My judgement: Checked: I ran pnpm test:storage myself against the disposable Postgres and it passed, including the crash-after-chunk-2 resume and duplicate-import cases. I made three calls on the design: skip a failed local endpoint and report it instead of blocking the import while Groq is healthy; publish valid notes with durable review flags instead of holding the whole source; and no database lock held across model calls, which Codex replaced with a renewable lease. Still open: migration 0003 is not yet applied to Neon, and no real transcript has been ingested yet. The review thread reproduced a lease race (an expired worker could still checkpoint after a lock wait) and a pgvector search-path failure; I required a failing regression test before each fix.
- Screenshot: [Disposable Postgres test](screenshots/2026-12-10_build_ingest-storage.png)

## 2026-12-11 — Review P11 resumable ingest

- Date: 2026-12-11
- Stage: Review
- Title: Review P11 resumable ingest
- Model / effort: gpt-6.2-sol / high
- Why: Verify T08 acceptance and check whether the ingest pipeline is ready to merge.
- Codex features used: Git diff inspection, GitHub CI verification, local test runs, disposable Postgres fixtures, and in-memory mutation testing.
- What was asked: Review acceptance, lease expiry and renewal, concurrent workers, atomic publication, error handling, input security, grants, and CI hygiene.
- What was produced: All T08 scenarios passed the committed synthetic storage suite. Separate checks reproduced expired renewals and checkpoints after row-lock waits and an embedding insert failure when pgvector is outside public. The storage suite still passed with the renewal timer delayed past the lease and the library revision increment disabled. Local lint, general tests, storage tests, and hosted CI passed on the reviewed code. The review pass made no implementation changes. The approved follow-up locked each claimed row before testing expiry, removed the explicit pgvector cast, verified the opened file handle, preserved the original error when releasing a lease failed, and narrowed the app grants. The new lease regression first reported [true, true] for expired checkpoint and renewal attempts. The pgvector regression first failed with SQLSTATE 42704. Both passed after the fixes. The suite now exercises the automatic heartbeat and the library revision change.
- Commits / PR: [PR #16](https://github.com/Ath-12/engram/pull/16), [reviewed head](https://github.com/Ath-12/engram/commit/9b4341ebbf6246c739a2e628520b759f71905937), [CI](https://github.com/Ath-12/engram/actions/runs/48597689186)
- My judgement: The review found a lease race and a search-path problem. After both were fixed I applied migration 0003 to Neon and ran my first real ingest.
- Screenshot: [Ingest lease race review](screenshots/2026-12-11_review_ingest-lease-race.png)

## 2026-12-11 — Windows PowerShell file verification fallback

- Date: 2026-12-11
- Stage: Review
- Title: Windows PowerShell file verification fallback
- Model / effort: gpt-6.2-sol / high
- Why: Keep verified file imports available to Windows users with the built-in shell.
- Codex features used: Source editing, Vitest, a local Windows shell selection check, and the disposable Postgres suite.
- What was asked: Try PowerShell 7 first, fall back to Windows PowerShell 5.1, and give a clear error if neither can verify the file.
- What was produced: Tested shell preference, fallback, and safe failure. A real import succeeded with Windows PowerShell 5.1 as the only available verifier. The real CLI reported the verification failure with both shells absent. Local lint, 154 Vitest tests, one pytest test, and the storage suite passed.
- Commits / PR: [PR #16](https://github.com/Ath-12/engram/pull/16)
- My judgement: No separate human check recorded; the fallback was exercised by the P11 review and the storage tests.
- Screenshot:

## 2026-12-11 — First real ingest

- Date: 2026-12-11
- Stage: Build
- Title: First real ingest
- Model / effort: GPT-6.2 Sol (evidence logging only; the ingest was run manually) / effort not recorded
- Original trailer record: The evidence-recording commit `a85f203` has GPT-6 / not reported. PR #32 subsequently normalized the model credit.
- Why: Verify that the merged ingest pipeline can complete on a real transcript with the configured providers.
- Codex features used: Workspace evidence logging and screenshot linking. Atharva ran the ingest CLI.
- What was asked: Record the first real ingest and its provider outcomes.
- What was produced: Source `9e2dc791` completed with 11 chunks, 44 notes, and 4,082 original tokens. The CLI reported 20 provider calls, including one skipped Ollama warm-up, eleven Groq HTTP 200s, and eight Groq HTTP 429s handled by automatic retries.
- Commits / PR: [P11 ingest PR](https://github.com/Ath-12/engram/pull/16) · [P11 closeout and first real-ingest evidence](https://github.com/Ath-12/engram/commit/a85f203) · [PR #17](https://github.com/Ath-12/engram/pull/17).
- My judgement: Checked: I ran pnpm ingest myself on one real transcript, about 4,000 tokens, and got 11 chunks and 44 notes; the Ollama warm-up was skipped and reported, and Groq rate limits were retried without my help. Still open: 44 notes from 4,000 tokens may be too fine-grained, and I haven't read the notes for quality yet.
- Screenshot: [First real ingest](screenshots/2026-12-11_build_first-real-ingest.png)

## 2026-12-11 — T09 brain-scoped search

- Date: 2026-12-11
- Stage: Build
- Title: Brain-scoped search and local P4 evaluation
- Model / effort: gpt-6.2-astra / high
- Why: Give agents cited notes from one relevant brain and measure retrieval as corpus coverage grows.
- Codex features used: Source inspection on main, approved implementation plan, TypeScript and SQL editing, Vitest, and disposable PostgreSQL integration tests.
- What was asked: Route a locally embedded query, rerank within one brain, expose each note's scores and evidence, and run the 30-query evaluation locally with aggregate-only reporting.
- What was produced: Core search with deterministic routing and ranking, read-only contradiction lookup, and a local eval runner with frozen fact matching. Lint, 164 Vitest tests, one pytest test, and the storage suite including synthetic evaluation passed. Migration 0004 was tested on disposable PostgreSQL. The Neon apply and first real evaluation await post-merge execution by Atharva.
- Commits / PR: Local branch `codex/engram-search`, commit `feat(core): add brain-scoped search and retrieval evaluation` · [PR #18](https://github.com/Ath-12/engram/pull/18)
- My judgement: Checked: I ran pnpm test:storage myself and it passed, including the cold-email routing, the explicit empty brain, and the check that retrieval never crosses into another brain. I made three calls: report recall over the 27 answerable queries and the three empty cases separately, plus a labelled all-30 figure; score support with a frozen text rule instead of LLM judging, so the eval costs no Groq quota and gives the same answer every run; and apply migration 0004 to Neon only after review and merge, by hand. Still open: the first real eval has not run, and with 1 of 16 corpus files ingested the score will be low; the text rule also misses paraphrases.
- Screenshot: [Storage test](screenshots/2026-12-11_build_search-storage.png)

## 2026-12-11 — T09 brain-scoped search review

- Date: 2026-12-11
- Stage: Review
- Title: Review P12 brain-scoped search
- Model / effort: GPT-6.2 Sol / effort not recorded
- Original trailer record: The review screenshot displays GPT-6.2 Sol High; the subsequent `1aedbbc` fix and `390b555` evaluation recording have gpt-6 / not exposed. The review credit above is retained.
- Why: Verify retrieval scope, ranking, database permissions, and private eval reporting before merge.
- Codex features used: Source and diff inspection, GitHub Actions verification, disposable PostgreSQL, local embedding checks, and in-memory regression probes.
- What was asked: Review PR #18 against main, verify each T09 acceptance check, and report findings by severity with file and line references.
- What was produced: Local lint, 164 Vitest tests, one pytest test, the cached MiniLM test, and disposable storage tests passed. Hosted CI passed on the reviewed head. The eval subprocess test timed out once and passed on a clean rerun. Reversing centroid order failed the storage suite. A fixed query sent to the embedder, a weakened candidate window, and dropping read-only mode each passed the suite. A synthetic mixed-provenance note remained visible after one supporting source became unpublished. The second real P4 run covered 2 of 16 frozen files and 2 of 30 queries, with 0.00% recall@5 and 1 of 3 empty queries passing. [Aggregate results](../eval/RESULTS.md) The initial review made no implementation changes. After approval, the provenance regression failed on the original SQL because it returned the mixed-provenance note and inline claim. Separate mutations failed for a substituted query, a shortened candidate window, and a read-write transaction. The final storage suite passed all four regression checks, including the incomplete-chunk case. The follow-up also bounded the eval CLI test and improved routing diagnostics.
- Commits / PR: [PR #18](https://github.com/Ath-12/engram/pull/18) at `79a9ac61df2d321edd28b256608a5f95e70b6278` · [CI](https://github.com/Ath-12/engram/actions/runs/48721965632)
- My judgement: The review thread found that a note citing one published and one unpublished source would have leaked the unpublished text; I required the stricter all-sources-published rule and failing-first tests, and ran the first real eval before merge so the PR carries a measured score. I compared the top note for one covered query with its golden fact and its cited passage: the note is faithful to its source but is a different claim, and it says 'the model' instead of naming its subject, so the 0.00% is a real product gap and not only the strict text rule.
- Screenshot: [Search provenance leak](screenshots/2026-12-11_review_search-provenance-leak.png) · [Real eval aggregates](screenshots/2026-12-11_test_first-eval.png)

## 2026-12-11 — T10 token proof and retrieval history

- Date: 2026-12-11
- Stage: Build
- Title: Token proof meter and query-free retrieval history
- Model / effort: gpt-6.2-sol / high
- Why: Measure the context returned by search and preserve the comparison when library contents change. Queries may contain secrets, so retrieval history omits query text.
- Codex features used: Source inspection, approved implementation plan, TypeScript and SQL editing, Vitest, and disposable Postgres integration checks.
- What was asked: Count a deterministic memory projection with pinned o200k_base, compare it with distinct original source totals from the same database snapshot, and log both baselines with ranks and scores.
- What was produced: A controlled 400-token projection gave exactly 19,600 saved (98%) and 3,600 saved (90%). Tests covered unrounded percentages, zero baselines, increases, overlapping chunks, unmatched notes, concurrent eligibility changes, history rollback, and query privacy. Lint, 167 Vitest tests, one pytest test, and the disposable storage suite passed. The synthetic eval measured 50% overall recall@5 and 100% on the covered query. The private P4 eval was not rerun. Migration 0005 was verified on disposable Postgres only.
- Commits / PR: Local T10 build commit on `codex/engram-proof-meter` · [PR #19](https://github.com/Ath-12/engram/pull/19)
- My judgement: Checked: I ran pnpm test:storage myself and worked out the two headline sums by hand: 400 returned against 20,000 saves 19,600 tokens (98%), and against 4,000 saves 3,600 (90%); both match the tests. I made two calls: Engram stores no query text at all, because queries can contain secrets and the proof only needs counts, ranks and scores; and percentages are computed from exact counts and rounded only for display. Still open: the baselines come from only two ingested files, so real savings numbers are not meaningful yet, and migration 0005 is not yet applied to Neon.
- Screenshot: [Token proof meter](screenshots/2026-12-11_build_token-proof.png)

## 2026-12-11 — T10 token proof meter review

- Date: 2026-12-11
- Stage: Review
- Title: Review P13 token proof meter
- Model / effort: GPT-6.2 Sol / effort not recorded
- Original trailer record: The review screenshot displays GPT-6.2 Sol High; `5201168` and `53920f5` record gpt-6.2-sol / medium for the fix and evidence. The review credit above is retained.
- Why: Verify the token accounting, query privacy, and database behavior before merge.
- Codex features used: Git and source inspection, GitHub Actions verification, disposable PostgreSQL, and in-memory regression probes.
- What was asked: Review PR #19 against main. Verify the T10 acceptance checks, snapshot and rollback behavior, grants, query privacy, project rules, and CI.
- What was produced: Severity-ranked review findings and regression fixes. The first sandboxed test run hit a Windows junction permission error and the rerun passed. The source eligibility race failed under read committed as expected. Before the fixes, the search transaction allowed all three library writes. New checks failed when a raw synthetic query crossed the SQL boundary, proof omitted citations, or the history write opened a second transaction. Migration `0006` restricts search to a transaction-local role with library reads and history inserts. Postgres denied all three library writes and the unmodified search passed the new checks, including distinct-source counts across notes and brains. Local lint, 167 Vitest tests, one pytest test, and disposable Postgres passed.
- Commits / PR: [PR #19](https://github.com/Ath-12/engram/pull/19) at `d15b848b5d02e8ce50d3ddaee4063f040108b2b3` · [CI](https://github.com/Ath-12/engram/actions/runs/48734115613)
- My judgement: The review thread found that search had lost its database-enforced write guard when history logging made it read-write, and that three tests would not have caught real regressions; I required a restricted search role and failing-first tests, and reran the real eval before merge.
- Screenshot: [Token proof write boundary](screenshots/2026-12-11_review_token-proof-write-boundary.png) · [Real P4 eval aggregates](screenshots/2026-12-11_test_eval-after-proof-meter.png)

## 2026-12-11 — T11 five stdio MCP tools

- Date: 2026-12-11
- Stage: Build
- Title: Expose five core operations over stdio MCP
- Model / effort: gpt-6.2-sol / high
- Why: Let two independent agents ingest and retrieve cited memories from the same library and verify both token savings figures.
- Codex features used: Source and contract inspection, an approved plan, the npm registry `dist-tag latest` metadata check that returned `@modelcontextprotocol/sdk` version `1.32.2`, and local verification with MCP clients and disposable Postgres.
- What was asked: Implement all five ADR 0003 tools, validate input and startup configuration, keep protocol traffic and operational diagnostics on their designated streams, test two-client retrieval and interrupted import replay, and document the Codex setup.
- What was produced: The stdio server, paged core brain reads, and a Codex configuration example with a 900-second tool timeout. Two independent stdio clients used a synthetic transcript to verify a timestamped citation, route explanation, and both savings calculations. The storage fixture also verified explicit empty search, cursor scope, manual replay, rejected path escapes, and reuse of a committed chunk after process loss. The startup suite covered missing and invalid settings. `pnpm lint`, `pnpm test` (181 Vitest tests and one pytest test), and `pnpm test:storage` passed locally. The first storage attempt stopped because Docker was off, and the rerun used the existing E: disk image. Local verification used no external providers, private corpus, or Neon. The build uses the existing migrations through `0006`.
- Commits / PR: Local Build commit on `codex/engram-mcp` based on `578db96` · [PR #20](https://github.com/Ath-12/engram/pull/20)
- My judgement: Codex's first plan did not say how a long import behaves against the client's tool timeout or which environment variables the server needs. I required a long timeout in the README, a clear startup failure when MODEL_CACHE_DIR or ENGRAM_IMPORT_ROOT is missing, and a test that a repeated ingest resumes from the committed chunks. I have not yet registered the server in my own Codex; that dogfood check comes after merge.
- Screenshot:

## 2026-12-11 — T11 five stdio MCP tools review

- Date: 2026-12-11
- Stage: Review
- Title: Review P14 stdio MCP contract and boundaries
- Model / effort: gpt-6.2-sol / medium
- Why: Verify the tool contract, private runtime boundaries, and test sensitivity before merge.
- Codex features used: GitHub and source inspection, real stdio clients, disposable Postgres, offline Linux symlink verification, and in-memory regression probes.
- What was asked: Review PR #20 against main for ADR output parity, stdio and error hygiene, containment, replay, interruption recovery, pagination, and regressions.
- What was produced: Local lint, workspace tests, and storage passed. Two clients verified all five tools and search parity with direct core. Windows junction and target-swap checks passed, along with a real POSIX symlink check of core. Child-process debug output exposed synthetic credentials on stderr during a Windows import. An injected uncaught exception exposed raw text and an absolute path on stderr. The stock tests caught a raw stdout write and removed input validation. The storage suite missed a fixed MCP query, removal of explicit absolute-path rejection, and removal of the opened-handle containment check. The dashboard comparison remains pending because the dashboard is a scaffold.
- Review fixes: A real Windows stdio import with Node child-process debugging detected four synthetic credential markers before the fix. With the PowerShell environment limited to `SystemRoot`, `PATH`, and two PowerShell settings, the import completed with no markers on stderr. A live handle check also passed with `pwsh.exe` off `PATH`, exercising the Windows PowerShell fallback. The injected uncaught exception test initially received the exception text and an absolute path. It now checks for exactly `Engram MCP runtime failed.` on stderr, empty stdout, and exit code 1. Forcing the first query made the second client query fail its brain assertion. Removing the explicit absolute-path guard accepted a valid in-root absolute path. Removing the opened-handle check let a simulated swap read a synthetic out-of-root file. Both guards and normal query handling were restored.
- Fix verification: `pnpm lint`, `pnpm test` (184 Vitest tests and one pytest test), and `pnpm test:storage` passed with caches and Docker storage on E:. The first workspace run timed out in an existing MCP startup test while the other checks ran. The standalone rerun passed.
- Commits / PR: [PR #20](https://github.com/Ath-12/engram/pull/20) at `82b310de7abdf76babd587cbf2f640f5b4943c56` against `578db968527317f10f5b0bf55583bc8b5fce2458`.
- Reconciliation follow-up (2026-12-20): The stderr leak was reproduced using synthetic database and provider credential markers. The evidence demonstrates the vulnerability. No real runtime credential exposure is shown.
- My judgement: The review thread reproduced a real leak: with Node child-process debugging on, the Windows import helper printed the server's DATABASE_URL and a provider key to stderr. I required a failing-first test, then a minimal environment for the helper, and I had the weak tests on queries and path checks tightened before merge.
- Screenshot: [Windows MCP stderr review](screenshots/2026-12-11_review_mcp-stderr-leak.png)

## 2026-12-11 — P14 Engram MCP dogfood

- Date: 2026-12-11
- Stage: Build
- Title: Dogfood Engram's stdio MCP server on project documentation
- Model / effort: gpt-6.2-sol / medium
- Why: Verify that the merged MCP server can import project documentation and return cited notes with a route explanation and both token comparisons.
- Codex features used: Engram MCP over stdio from a local SDK client, Git branch verification, and workspace evidence logging. The client normalized the configured Windows model-cache path before starting the server.
- What was asked: Call `list_brains`, import the decisions and architecture documents with `ingest_source`, and ask `search_memory` “why do we use two token baselines?” Record the live results and commit the evidence locally.
- What was produced: `list_brains` returned one brain, Inbox, with 108 searchable notes and no next page. `engram-decisions.md` completed with 5 chunks and 38 notes (source `0144d672-701c-463e-b062-ba0515978ca2`). `engram-architecture.md` completed with 9 chunks and 69 notes (source `d5bdd941-f7b3-4848-81c3-ea7b75b9d4c8`). Both imports reported `reused: false`, for a total of 14 chunks and 107 notes.
- Search result: Search `e2fb8d29-1648-4bc1-aed4-99c91ca442ee` automatically routed to Inbox, which had 215 searchable notes. The route reason was “This brain had the highest centroid similarity.” (centroid similarity 0.207523606684187). The five notes returned 700 `o200k_base` tokens. The whole-library baseline was 13,983 tokens, saving 13,283 (94.99%). The searched-brain baseline was also 13,983 tokens, saving 13,283 (94.99%). Inbox was the only searchable brain. The first note mentioned two baselines. None of the five explained their different purposes.
- Returned notes and citations (byte spans are end-exclusive):
  1. “A writing agent can search the Marketing / Cold Email category, retrieve only the relevant notes, and view token savings compared with two original‑text baselines.” `engram-architecture.md`, Engram architecture, chunk 0, UTF-8 bytes `100–246`, source `d5bdd941-f7b3-4848-81c3-ea7b75b9d4c8`, chunk ID `04db0c12-56f1-4675-b156-7abf1cbe54c0`.
  2. “Start with a target of 600 tokens per chunk and an 800‑token maximum, prefer heading, paragraph, or transcript‑turn boundaries, and use the P4 golden set to confirm or adjust these settings.” `engram-decisions.md`, Decisions, chunk 2, UTF-8 bytes `2850–3035`, source `0144d672-701c-463e-b062-ba0515978ca2`, chunk ID `9669a4ce-2e68-4c72-87ec-07cfeafc0bdf`.
  3. A transcript note about the approximate number of words per token. Existing transcript, Transcript, chunk 3, UTF-8 bytes `2558–2666`, 0–94 seconds, source `fcc7243a-8dd5-407e-8e49-2f14b0b9d9f6`, chunk ID `ee72d906-85f5-4405-a8b8-04467f71a88a`.
  4. “The model’s 256‑word‑piece budget fits short notes; length is checked with its own tokenizer, including special tokens.” `engram-architecture.md`, Ingest, distil, and embed, chunk 2, UTF-8 bytes `4082–4196`, source `d5bdd941-f7b3-4848-81c3-ea7b75b9d4c8`, chunk ID `b8c6d338-3350-4ff1-b09b-7e2a4d9f98cf`.
  5. “Passage offsets are defined as zero-based, end‑exclusive UTF‑8 byte positions into the original source.” `engram-decisions.md`, Decisions, chunk 3, UTF-8 bytes `5264–5362`, source `0144d672-701c-463e-b062-ba0515978ca2`, chunk ID `9c5737aa-32be-4dc7-ab68-e689ba76389f`.
- Verification: `pnpm lint` passed. `pnpm test` passed with 184 Vitest tests and one pytest test after rerunning with Windows junction permissions.
- Commits / PR: Local evidence commit on `codex/p14-dogfood` based on `1ea979b` · [PR #21](https://github.com/Ath-12/engram/pull/21)
- My judgement: Engram worked end to end inside my own Codex: two imports, a cited search and both savings figures. I read the five returned notes and none explained why we use two baselines, and an unrelated video note ranked third because everything is in Inbox. I recorded that as a retrieval-quality finding for P26 and did not tune ranking in this change.
- Screenshot: [Codex search through Engram MCP](screenshots/2026-12-11_build_codex-uses-engram.png)

## 2026-12-12 — T12 source correction and retirement

- Date: 2026-12-12
- Stage: Build
- Title: Source correction and retirement
- Model / effort: Planned on gpt-6.2-astra / high. Implemented on gpt-6.2-sol / high.
- Why: Withdraw outdated support immediately and preserve the source versions and citations needed to inspect what changed.
- Codex features used: Source inspection, PowerShell and Git, synthetic fixtures, disposable Postgres, and MCP stdio tests.
- What was asked: Implement T12 with atomic correction, an append-only retirement record, consistent retrieval snapshots, and two local commands with redacted output.
- What was produced: Migration 0007, core retirement and history operations, resumable correction, retirement-aware retrieval, local commands, and regression tests. A failed publication leaves the old version searchable. The existing five MCP tools use committed lifecycle state. The workspace pnpm reporter suppresses command banners that would echo retirement reasons.
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The unit suite required Windows junction permission on rerun. The disposable storage suite verified snapshots, both baselines, centroid changes, rollback, replay, grants, and two-client MCP visibility. The existing synthetic scorer asserted recall@5 of 0.50 for its fixture. No private P4 corpus evaluation or Neon migration was run.
- CI follow-up: A clean Linux checkout reproduced both CLI stderr failures. Node printed a startup notice when the optional `.env.local` file was absent. The lifecycle commands now load the file when present and keep a clean checkout's error output to the fixed usage line.
- Commits / PR: [T12 Build commit](https://github.com/Ath-12/engram/commit/e2694da6e6d9c3b88c15bd9072b0af0a138b49ba) on `codex/engram-retirement` · [PR #22](https://github.com/Ath-12/engram/pull/22)
- My judgement: Codex asked when a corrected version should become searchable. I chose the atomic switch, so a search can never see both the old and the new version, and a failed publication leaves the old one in place. I also required local retire and correct commands, because core functions alone could not be run on my real library. I have not yet run them against my real library; that check comes after review. On my real Neon library I imported a throwaway file, corrected it, then retired it, and searching through Codex returned the old text, then only the corrected text with its new citation, then nothing. The review thread found that a correction whose replacement failed distillation retired the old version and left nothing searchable; I required a failing-first test and a fix before merge.
- Screenshot:

## 2026-12-12 — T12 source correction and retirement review

- Date: 2026-12-12
- Stage: Review
- Title: Review P15 source correction and retirement
- Model / effort: gpt-6.2-sol / high
- Why: Verify that retiring or replacing a source preserves history and keeps search and both token baselines consistent.
- Codex features used: GitHub Actions inspection, source review, disposable pgvector Postgres, real runtime role probes, CLI stream capture, and in-memory mutations.
- What was asked: Review draft PR #22 against main, reproduce findings, verify retirement and correction including races, check role grants and CLI output, and publish only this evidence entry.
- What was produced: A merge-blocking reproduction. When distillation exhausted its invalid-response budget, correction published zero notes, stored one review flag, and retired a searchable predecessor. Neither version appeared in search, and a retry with a working provider reused the empty result with zero provider calls. The frozen evaluation also counted a retired source as covering a query that had no searchable support. Disposable checks passed for retirement visibility, both brain counts and token baselines, historical retrieval rows, successful correction with a new citation, transaction rollback, competing corrections, ordinary ingest of a staged replacement, retirement during correction, and migration from 0006 without bootstrap. Real SET ROLE probes confirmed retirement history permissions. Both CLI commands redacted synthetic markers, and the MCP startup check emitted zero stdout bytes with missing configuration.
- Mutation checks: The storage suite caught the missing candidate filter, a separate commit before predecessor retirement, acceptance of a conflicting retirement replay, and removal of the predecessor selection check. It still passed when the staging-only retired-predecessor guards were removed. Reordering the writes inside the same transaction also passed and preserved atomic visibility.
- Review fixes (gpt-6.2-sol / medium): A flagged correction chunk with zero accepted notes stays pending and reports a retryable failure with the staged source ID. A working provider resumes that source, reuses completed checkpoints, and retires the predecessor only on publication. A replacement with valid empty responses for every chunk stays staged and returns a distinct non-retryable error with its staged ID. It has no searchable notes to replace the predecessor. Evaluation coverage uses active published versions of frozen files.
- Regression evidence: Before the correction fix, the disposable test failed with `Missing expected rejection`. Afterward it verified the staged ID, unchanged search and proof, a successful retry that only processed the unfinished chunk, and the separate valid-empty case. Removing both early guards made fresh and staged corrections reach inference before the publication guard rejected them. Restoring the guards passed both cases. Before the eval filter, the retired fixture made coverage report two queries instead of one. The filter passed the same test with one active file and one covered query.
- Verification: Local pnpm lint and pnpm test:storage passed. The exact pnpm test command passed with Windows junction access and workspace concurrency set to one. The serial diagnostic run showed 204 Vitest tests and one pytest test. Earlier failed attempts showed only a package-level pnpm diagnostic. A controlled failing Vitest assertion stayed visible with either reporter and exited nonzero. Fixtures, caches, and Docker storage used E:. The review used synthetic data and disposable databases.
- Fix verification: Local `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. An overlapping Windows test run reported an MCP package failure. `pnpm test` passed on its own with workspace concurrency set to one and junction access. Caches and disposable Postgres used E:.
- Real-library check: Migration `0007` was applied to Neon from this branch. Atharva imported a throwaway file, published a correction that retired its predecessor in the same database commit, and then retired the corrected version. Searches through the Codex MCP server returned the first version, then only the corrected version with its new citation, then no results.
- Commits / PR: [PR #22](https://github.com/Ath-12/engram/pull/22), reviewed at [d5a3d60](https://github.com/Ath-12/engram/commit/d5a3d60f5263f21c28bb2522fbfa415c3fe2e74b) against b4c1229. [CI on the reviewed head](https://github.com/Ath-12/engram/actions/runs/48883989473).
- My judgement: The review found that a failed replacement could still retire the old version. After the fix I applied 0007 to Neon and tested correction and retirement on a throwaway source.
- Screenshot: [Correction data-loss reproduction](screenshots/2026-12-12_review_correction-data-loss.png) · [Real-library correction](screenshots/2026-12-12_test_real-library-correction.png)

## 2026-12-12 — T13 nightly Python dream runner

- Date: 2026-12-12
- Stage: Build
- Title: Publish versioned dream snapshots from stored vectors
- Model / effort: gpt-6.3-astra / high
- Why: Nightly processing must preserve the last successful result when work is interrupted, a source is retired or another run publishes first.
- Codex features used: Plan Mode, GitHub comparison, source inspection, PowerShell, Git, TypeScript, Vitest, pytest and disposable PostgreSQL 17 with pgvector.
- What was asked: Build a one-cycle Python runner and TypeScript provider bridge, prove unchanged retrieval and restricted database access, and stop at the local commit.
- What was produced: Migration `0008`, a restricted dream role, shared eligibility views, run history, versioned membership staging, atomic publication, expiry recovery and `pnpm dream`. The worker reads existing vectors and leaves live assignments unchanged. The bootstrap administrator must rerun the updated bootstrap before migration. Labels and claim checks use a private stdio bridge to core. No hosted database or real provider was used.
- Before editing search: On base `ba9a584`, the existing cold-email fixture routed automatically to Marketing / Cold Email with 2 notes and centroid similarity 0.9486832854847513. Ranks 1 and 2 had cosine scores 1 and 0.800000011920929 and rerank scores 1 and 0.6800000101327895. Whole-library and brain baselines were 19 and 9. Explicit Operations had 1 searchable note, 0 hits and baselines 19 and 4. The retirement fixture changed baselines from 24 and 20 to 10 and 6, left 1 searchable note in each brain and routed to Retirement comparison. The overlap test counted 4,000 brain tokens and a 6,000-token whole-library increase.
- Search proof: Captured the [fixed-ID fixture](../scripts/storage/fixtures/search-before-dream.json) before changing search. Exact comparison passed before and after the change, including rank ties, notes, flags, citations, route, scores, brain counts and both token comparisons. The routing and candidate plans retained the same operation sequences. In 301 alternating warm samples per version, median execution times in milliseconds were 0.266 to 0.267 for routing and 0.227 to 0.216 for candidates. These measurements describe only the synthetic fixture.
- Verification: Local `pnpm lint`, `pnpm test` and `pnpm test:storage` passed. The worker had 12 unit tests and 15 database-backed tests. The disposable suite verified upgrade from 0007, role denials, fixed function search paths, provider round trips with a fake, interruption, rollback, stale publication, retirement and recovery. Synthetic recall@5 remained 0.5 with 1/1 empty cases passing. The private P4 evaluation was not run. Earlier migrations were unchanged.
- Commits / PR: [Implementation commit](https://github.com/Ath-12/engram/commit/5b83ceed239b6c14bfe757184241763ccdbe0f87) · [PR #23](https://github.com/Ath-12/engram/pull/23).
- My judgement: Codex asked what T13 should publish and which database role the worker should use. I chose a versioned snapshot that leaves live memberships untouched, and a restricted engram_dream role switched on inside each transaction. I also required proof that moving eligibility into shared database objects left search results, scores and baselines identical. I have not yet run the runner on my real library; that check comes after review. On my real Neon library I reran the bootstrap, applied migration 0008 and ran the dream cycle twice; both runs read, staged and published 215 notes. The review thread found that a Python crash leaked absolute paths under Node child-process debugging and that bootstrap accepted unexpected holders of the runtime roles; I required failing-first tests and fixes before merge.
- Screenshot:

## 2026-12-12 — T13 nightly dream runner review

- Date: 2026-12-12
- Stage: Review
- Title: Review P16 nightly dream runner and provider bridge
- Model / effort: gpt-6.2-sol / high
- Why: Verify that the last successful snapshot survives interruption and library changes, that search stays consistent, and that the worker runs with limited access and redacted output.
- Codex features used: GitHub Actions inspection, source review, PowerShell, two-session disposable PostgreSQL probes with real runtime roles, Windows CLI and Python stream capture, and in-memory SQL mutations.
- What was asked: Review draft PR #23 at `a1b6de8` against `main`. Reproduce all findings, run the three local checks, and publish the review evidence entry.
- What was produced: A changes-requested review. With `NODE_DEBUG=child_process` on Windows, `pnpm dream` printed the absolute interpreter and working-directory paths to stderr. The forced Python crash reproduced the path leak. The captured streams contained none of the synthetic credential, note, vector, raw traceback, or database-error markers. Bootstrap reran successfully and rejected unexpected memberships and options on the three managed roles, but it also accepted pre-existing grants of `engram_dream` and `engram_search` to an unrelated principal. That principal retained inherited access.
- Verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed locally. Independent Postgres checks confirmed stored vector reads, invisible staging, rollback, atomic publication, same-revision competition, failure and expiry handling, hard-kill recovery, ingest and retirement staleness, retirement filtering of older snapshots, and rejection of extra or substituted memberships. Both a fresh database and a database seeded on `0007` and upgraded to `0008` matched the frozen search fixture, including scores, routes, both baselines and brain counts. The upgraded data included a retired source and a note with mixed provenance. Real `SET ROLE` probes produced 116 expected denials. All six owner functions had fixed search paths, qualified Engram relations, static SQL and revoked PUBLIC execute. The Python summary and provider round trip used only protocol frames on stdout. Docker disks, the Python venv and test caches used E:.
- Mutation checks: The storage suite caught removal of the revision, previous-publication and expiry checks, and caught removal of retirement filtering from the current view. It caught an extra search grant to update active embeddings. It passed with an extra dream grant to truncate retrieval log items. The unmodified migration denied that operation in a real dream-role session.
- Review fixes (gpt-6.2-sol / medium): The Windows crash regression failed because Node printed the interpreter and working directory. It passed after the debug-enabled launcher moved the Python spawn into a thread with its own environment. The bootstrap regression initially accepted an unrelated recipient of all three managed roles. It passed after bootstrap rejected those grants. A separate fixture verified first provisioning and an idempotent rerun as a non-superuser administrator with PostgreSQL's automatic ADMIN-only membership. The expanded real-role probes cover TRUNCATE, DELETE and forbidden UPDATE columns across all Engram tables. Adding the extra dream-role grant in memory now fails on `TRUNCATE engram.retrieval_log_items`.
- Fix verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed on Windows with the venv, temporary files, caches and Docker disk on E:. The exact `pnpm dream` command with child-process debugging emitted only its fixed diagnostic for a synthetic connection failure.
- Real-library check: Atharva reran bootstrap as the database owner, applied migration `0008` to Neon from this branch, and ran `pnpm dream` twice. Both runs read, staged and published 215 notes and produced distinct run records.
- Commits / PR: [Draft PR #23](https://github.com/Ath-12/engram/pull/23), reviewed at [a1b6de8](https://github.com/Ath-12/engram/commit/a1b6de837c089e3b878cb0745d21bc7e27e24b09) against `ba9a584`. [CI passed on the reviewed head](https://github.com/Ath-12/engram/actions/runs/48897053477).
- My judgement: The review found a Windows path leak and a missing role check. After the fixes I reran bootstrap, applied 0008 and ran the dream twice on my real library: 215 notes each time.
- Screenshot: [Windows dream path leak](screenshots/2026-12-12_review_dream-path-leak.png) · [Real-library dream runs](screenshots/2026-12-12_test_real-library-dream.png)

## 2026-12-12 — T14 duplicate merges and lineage

- Date: 2026-12-12
- Stage: Build
- Title: Publish duplicate merges with reversible lineage
- Model / effort: gpt-6.3-astra / high
- Why: Retrieve repeated advice once while keeping each source inspectable and restoring independently supported originals when a source retires.
- Codex features used: Plan Mode, GitHub comparison, source inspection, PowerShell, Git, Vitest, pytest and disposable PostgreSQL 17 with pgvector.
- What was asked: Extend T13 with stored-vector candidates, provider-confirmed equivalence, preserved originals and immediate retirement handling. Prove repeat runs, qualifiers, provider failures, search, both token baselines and snapshot behavior using synthetic fixtures.
- What was produced: Migration `0009` publishes same-brain groups through the restricted dream role. Every new pair needs matching scope, conditions and advice. The result copies the lowest-UUID original's wording and stored vector and unions distinct citations. A sorted-input fingerprint reuses an existing result. Retirement and correction immediately withdraw affected results while T13's all-citations rule continues to govern each original. Search resolves manual locators and existing flags through active lineage. Import counts exclude derived notes.
- Calibration: The 0.90 cosine similarity threshold is provisional and untested on real notes. The worker defines it once as `MERGE_COSINE_THRESHOLD`.
- Regression evidence: Before implementation, the fixture published both duplicates, skipped the qualifier check and reported success in the timeout and invalid-verdict cases. The updated tests verify that either provider failure preserves the previous publication and all previously searchable originals with their citations. Further failing tests exposed lost manual locators, missing flags, inflated import counts and reuse of an inactive result. The final suite covers those cases, later group extensions, competing runs, rollback, expiry, unchanged retrieval logs and retirement of either contributor.
- Verification: Local `pnpm lint`, `pnpm test` and `pnpm test:storage` passed, including 22 worker unit tests and 31 dream storage tests. Fresh migrations, the populated `0008` upgrade without another bootstrap, role checks and frozen search parity passed. Synthetic recall@5 was 0.5 with 1/1 empty cases passing. No private P4 evaluation, real provider calls or Neon operations. The venv, caches and Docker disk were on E:.
- Commits / PR: [Implementation commit](https://github.com/Ath-12/engram/commit/52180aea0641254e094b2a6279c5b9de03e42da4) · [PR #24](https://github.com/Ath-12/engram/pull/24).
- My judgement: Codex asked three scope questions about merging. I chose same-brain merges only, kept T13's rule that a mixed-support original stays hidden, and let a later duplicate extend an existing group instead of freezing it. I also required a test that a provider timeout leaves the previous publication and every original searchable. The 0.90 similarity threshold is a provisional guess that I have not yet tested on my real library. On my real library the first dream merged two pairs, and reading them next to their originals showed one joined the same sentence from two different videos, because the notes name no subject; a rerun also changed the count between runs. I required entity grounding, cached pair verdicts and a repeat check, each with a failing-first test, and consecutive real runs then published 215 notes every time.
- Screenshot:

## 2026-12-12 — T14 duplicate merges and lineage review

- Date: 2026-12-12
- Stage: Review
- Title: Review P17 duplicate merges and lineage
- Model / effort: gpt-6.2-sol / high
- Why: Verify that the dream cycle preserves originals and that merge publication, retirement, search and lineage agree.
- Codex features used: GitHub Actions inspection, exact-head source review, PowerShell, disposable PostgreSQL 17.12 with pgvector, a synthetic loopback provider, Windows stream capture and isolated mutation tests.
- What was asked: Review draft PR #24 at `92cc1ed` against `main`. Reproduce findings locally, verify T14 acceptance, run lint, unit tests and storage tests, and publish an evidence-only commit.
- What was produced: Changes requested. Publishing an equivalent pair under one embedding revision, then activating replacement vectors for both originals under a new revision, made two consecutive dream runs fail after reading and staging both originals. The previous publication pointer and historical merge remained, and search still returned both originals. The lookup uses a fingerprint of original IDs alone and reuses a result that cannot satisfy the new run's vector tuple. An open contradiction attached to a current merged result lost its inline opposing claim after a third original extended that merge. The extended result showed zero flags, the opposing original showed one flag ID without its inline claim, and both notes remained searchable. The search mapping follows original input IDs and misses the superseded result ID. [Merge publication](../db/migrations/0009_duplicate_merges.sql) · [Search evidence](../packages/core/src/search-store.ts)
- Initial synthetic verification (2026-12-12): Scenario tests confirmed all-pairs and same-brain grouping, exact representative text and stored vector, distinct provenance, intact originals and historical memberships, stable repeat IDs, and retained history when extending a group. Synthetic qualifier, scope, condition, attribution and advice differences stayed separate on scripted non-equivalent verdicts. T14 search passed for flags on originals and failed for a flag on a superseded result. Retirement of either contributing source and source correction updated search, `get_brain`, `list_brains`, routing centroid and both baselines at the commit. Mixed-support originals stayed hidden and a run staged before retirement became stale. A clean `0009` installation and a populated `0008` installation upgraded without rerunning bootstrap matched the frozen T13 fixture, including ranks, scores, route, baselines and brain counts. Windows lint, tests (216 Vitest and 22 pytest), and the full storage suite (including 31 dream database tests) passed. The first restricted unit run failed in core and passed on a rerun with Windows filesystem permissions.
- Security and disk: Verified six owner functions with fixed search paths, qualified Engram relations, static SQL and revoked PUBLIC execute. Real `SET ROLE` checks denied `TRUNCATE`, `DELETE` and forbidden `UPDATE` on merge tables to the dream, search and app roles. The Windows CLI streams contained none of the synthetic credentials, absolute paths, note markers or raw tracebacks with `NODE_DEBUG=child_process`. Invalid provider responses, retry exhaustion and a loopback request timeout preserved the publication and search results. The worker environment excluded provider keys and the worker used stored vectors without computing embeddings. The bridge kept note text in quoted JSON separate from system instructions. Adversarial model behavior remains unverified. Test files, venv, caches, pnpm store and Docker storage used E:.
- Mutation checks: The combined unit and database suites caught all six mutations. Claim-check bypass, all-pairs bypass and cross-brain plans failed Python unit and database checks. Skipping retirement restore, randomizing the merge fingerprint and attempting to delete an original passed the Python unit suite and failed database tests. PostgreSQL also rejected the original deletion on a provenance foreign key. The unchanged comparison passed all 31 dream database tests.
- Review fixes (gpt-6.2-sol / medium): The revision regression first recorded two failed runs after activating a new revision for both originals. Migration `0010` includes the model ID, revision and pooling in the merge key. Both runs then succeeded, reused the current result, copied the current representative vector and returned identical search results across reruns. An upgrade with a published `0009` merge kept its result and history and reused it under the matching configuration.
- Lineage regression: Before the fix, search returned no flag on the new result after extension, even though both sides displayed each other before extension. Search now resolves a historical result to a current group containing all its originals. The regression verifies the same flag ID, inline opposing text and citations in both directions, and the exact compact-JSON token count before and after extension. All 33 dream database tests passed in the full storage suite.
- Fix verification: `pnpm lint` and `pnpm test:storage` passed using E: caches. The default local `pnpm test` hit five-second Windows MCP startup timeouts. All unit assertions passed on a rerun using a temporary extended startup budget for those tests. The committed tests and CI configuration retain their original time limits.
- Real-library finding (gpt-6.2-sol / medium): The first dream merged two cross-source pairs whose subjects were implicit: “The video is in English” and “The curriculum covers more than ten AI tools.” The video notes described different videos, and the curriculum notes did not establish a shared entity. Before the fix, each synthetic pair published one result instead of two; both now stay separate, while claims naming the same entity still merge. After Atharva applies `0011` with `pnpm db:migrate` and runs the updated `pnpm dream`, the two existing merges observed in the library will be rechecked. A successful run restores the eligible originals and their citations for rejected groups and retains the old results and lineage in history. A provider failure preserves the previous publication. The disposable regression verified restoration and unchanged search on the next run. No migration or dream was run on Neon for this fix.
- Real-library fix verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed with caches on E:. The storage suite passed all 39 dream database tests, including the upgrade of a published merge and timeout preservation during rechecking. The cosine threshold remains 0.90.
- Real-library idempotence follow-up (gpt-6.2-sol / medium): At library revision 7, consecutive runs published 214 and 213 notes. The second republished the historical “The video is in English” merge and replaced its two separately published originals. Before the fix, an always-equivalent fake merged both unnamed cross-source pairs, and a flipping fake changed publication on the second run. Migration `0012` stores pair decisions by input digest and policy version in the publication transaction. Claim checks use temperature 0 and require a repeat positive, and cross-source pairs also require matching, non-generic names quoted from both notes. The unnamed and flipping fixtures each cached one rejection across reruns. The named fixture cached one acceptance. Search stayed stable on unchanged inputs.
- Before the `0012` production rollout (2026-12-12): Read-only inspection found that the verdict table did not yet exist. The updated worker was expected to recheck the two active merges under the new policy: “The video is in English” (`bbdf0490`) and “The curriculum covers more than ten AI tools” (`ef585038`). Rejected groups restore their eligible originals while preserving merge history. At this point the migration had been tested in disposable PostgreSQL. A production verdict count was not recorded.
- Idempotence fix verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed with caches on E:, including 42 dream database tests. The storage suite verified that staged verdicts stay invisible and an expired or rolled-back publication leaves no cache rows. The cosine threshold remains 0.90.
- Commits / PR: [Draft PR #24](https://github.com/Ath-12/engram/pull/24), reviewed at [92cc1ed](https://github.com/Ath-12/engram/commit/92cc1edd7eec21188610d9c0fd02ede73e1b9be9) against `1ed9989`. [CI passed on the reviewed head](https://github.com/Ath-12/engram/actions/runs/48930280170).
- My judgement: On my real library the first dreams wrongly merged notes from different videos and the count changed between runs. After the fixes and migrations my runs stayed at 215.
- Subsequent human verification (2026-12-12): Atharva applied migrations `0009` through `0012` to Neon from this branch. The first real dream merged two pairs. Reading the merged notes beside their originals showed one pair described two different videos in the same words and the other discussed an unnamed curriculum. Consecutive runs published 214 and then 213 notes. After the entity-grounding rule, cached verdicts and repeat check, two consecutive real runs each published 215 notes.
- Screenshot: [Superseded merge flag review](screenshots/2026-12-12_review_merge-flag-lost.png) · [Real-library search check](screenshots/2026-12-12_test_real-library-merges.png) · [Real dream runs before and after the fix](screenshots/2026-12-12_test_real-library-merges-after-fix.png)

## 2026-12-12 — T15 contradictions

- Date: 2026-12-12
- Stage: Build
- Title: Detect contradictory claims and preserve human resolutions
- Model / effort: Planned and implemented on gpt-6.3-astra / high. The push and PR step was started on gpt-6.2-astra by a model-picker mistake, hit the session limit, and finished on gpt-6.2 at low effort.
- Original trailer record: `d4ea767` records gpt-6.3-astra / high for implementation and `121edc6` records gpt-6.2-astra / low for judgement publication. The model-picker and session details above are historical account details unverified by the trailers.
- Why: Keep incompatible advice inspectable with both sets of citations and let a human settle a disagreement once. Bound the number of new pairs sent for provider checks each night.
- Codex features used: Repository inspection, PowerShell, Git, workspace editing, Vitest, pytest, MCP stdio and disposable PostgreSQL 17 with pgvector.
- What was asked: Extend the merged dream runner using stored vectors, conservative provider checks, a 40-pair budget, inline MCP evidence and token accounting. Preserve flags through merges and support changes. Add safe local listing and resolution commands. Leave dashboard presentation for T19 and T21.
- What was produced: Policy 3 checks eligible same-brain pairs in descending cosine order with ordered note IDs breaking ties. An incompatible result needs two agreeing checks with matching conditions, qualifications and entity names quoted verbatim from each note. The provisional contradiction cutoff is 0.75. The merge cutoff remains 0.90. Migration `0013` publishes flags and cached decisions with the snapshot, preserves resolutions and records the deferred count. The app can resolve an open flag through a restricted function. No bootstrap rerun is required from `0012`. The commands are `pnpm contradictions:list` and `pnpm contradictions:resolve`.
- Regression evidence: The original worker checked all 45 pairs and returned no flag for the planted conflict. The updated worker checked 40, deferred five and checked only those five on the next run. A 55-pair fixture deferred 15 without creating any flags or merges, then produced both on the next run. Tests also covered an unnamed cross-source subject, different qualifications, flipping verdicts, rollback, expiry, stale publication, resolution during a fresh check, merge extension, retirement and restored support. A real stdio fixture compared both directions of `search_memory` with core. An independent compact JSON count matched the proof and retrieval log. The frozen search JSON stayed unchanged, with a separate assertion for the retired opponent's hidden flag.
- Verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed on Windows, including 48 worker unit tests and 51 dream storage tests. The migration upgrade from `0012` passed without rerunning bootstrap. Used fake providers, synthetic data and disposable local Postgres with the venv, caches and Docker disk on E:. No Neon changes, real provider requests or private corpus evaluation.
- Commits / PR: [Implementation](https://github.com/Ath-12/engram/commit/d4ea7673cc9f397c1138f515f01a4665b658a0ae) · [PR #25](https://github.com/Ath-12/engram/pull/25).
- My judgement: Codex's plan proposed a throwaway dashboard search page and had no cap on provider calls. I took the dashboard page out of scope, because MCP search already covers the acceptance check, and I required a per-run budget of new claim checks, because one real dream on my 215 notes could have used up Groq's daily token limit. The 0.75 contradiction threshold is a provisional guess, and I have not yet run the new step on my real library.
- Screenshot:

## 2026-12-12 — T15 contradictions review

- Date: 2026-12-12
- Stage: Review
- Title: Review P18 contradiction detection, publication and retrieval
- Model / effort: gpt-6.2-sol / high
- Why: Verify whether the worker can safely publish a disagreement, bound provider traffic and preserve human resolutions.
- Codex features used: Source inspection, PowerShell, Git, GitHub Actions, local fake providers, MCP stdio, disposable PostgreSQL and isolated mutation tests.
- What was asked: Review PR #25 at `121edc6` against `4f8c2bb`, reproduce findings, verify acceptance and test strength, and publish evidence only.
- What was produced: Changes requested. An always-incompatible fake returned exact Acorn quotes and asserted matching conditions and scope twice. The worker accepted a contradiction between approval for new orders only and a prohibition for renewals only. Grounding validates the entity string, while both statements about applicability are trusted provider booleans. The bridge kept instruction-like synthetic note content in the user JSON message, but fake-provider tests do not establish resistance to model-level prompt injection.
- Budget: Forty cross-source equivalent pairs produced 120 bridge requests locally, including grounding and repeat calls. A loopback fake exercised three attempts on each of two providers for one bridge request. The derived maximum is 360 times the configured provider count, or 720 attempts with two providers. There is no absolute configured-chain or per-dream attempt cap. Deferrals remained undecided, were checked on the next run and produced no side effects before being checked. A seeded policy-2 row was ignored by policy 3, and the new verdict was reused on the next run.
- Retrieval and lifecycle: Both originals remained searchable with unchanged rank and scores. The storage suite checked inline opposing evidence, independent compact-JSON token counts, retrieval-log agreement, cross-brain ID-only responses, merge extension, retirement and restored support, and resolution through reruns and republication. The frozen fixture bytes were unchanged. Windows pnpm CLI probes under child-process debugging produced expected success, unknown-ID, replay and usage statuses, with no synthetic credentials, path, note text, rationale or reason in either stream.
- Roles and migration: Disposable fixtures exercised a populated upgrade to 0013 without bootstrap and real role checks for restricted functions and table writes, including TRUNCATE, DELETE and UPDATE. An additional catalog and SQL probe verified the resolution function's fixed search path, revoked PUBLIC execute, and blank-reason and unknown-ID behavior.
- Mutation checks: All seven targeted regressions caught the injected errors. Grounding, repeat, deferral caching and inline token omission were caught by unit assertions. Hiding a flagged note, reopening a resolution and skipping retirement hiding were caught by disposable-storage assertions. Mutations ran only in ignored E: copies.
- Verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed locally, including 51 dream storage tests. Initial concurrent runs hit Windows subprocess timeouts and passed when rerun sequentially. Docker VHDs, temporary files, caches and Python venv were on E:. Used synthetic data and loopback fixtures. No private corpus, real provider or Neon access.
- Trailers: `d4ea767` matches gpt-6.3-astra / high. `121edc6` records the gpt-6.2-astra / low session that wrote the evidence commit. The Build entry records the separate session that finished publication. Existing commits and trailers were preserved.
- Commits / PR: [Draft PR #25](https://github.com/Ath-12/engram/pull/25) · [CI passed on the reviewed head](https://github.com/Ath-12/engram/actions/runs/48981624930).
- Review fixes (2026-12-13, gpt-6.2-sol / medium): The Acorn regression first received an incompatible verdict for new orders versus renewals. Policy 4 now checks each scope quote in its own note, compares normalized scope and caches rejection for mismatched, missing or ungrounded quotes. Matching-scope claims still flag after confirmation. The provider regression first let fallback send a fourth request after a three-attempt test guard. The real dream launcher now shares a 120-attempt budget across grounding, confirmation, retries and fallback, and uses at most two eligible configured providers. The disposable launcher test sent 120 attempts, cached 13 complete pairs and deferred 32. The next run checked those 32 without revisiting the 13. The summary reports attempts and deferrals.
- Fix verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed locally with caches on E:. Migration `0014` was tested with disposable PostgreSQL.
- My judgement: Codex's first plan proposed a throwaway dashboard search page and had no cap on provider calls. I cut the page and asked for a 40-pair budget. Review then found the detector trusted the provider's word that two claims had the same conditions, and that the budget still allowed hundreds of HTTP attempts. Both were fixed failing-first, with quotes now verified against the notes and a hard cap of 120 attempts. I applied migrations 0013 and 0014 to my real library and ran dream four times. The first run failed and I did not investigate why. The second published all 215 notes and the next two were stable. The contradiction list is empty, so the detector has not yet been tested on a real contradiction. Thresholds 0.75 and 0.90 are still provisional.
- Screenshot: [Disjoint conditions review](screenshots/2026-12-12_review_contradiction-disjoint-conditions.png)

## 2026-12-13 — Whole-project review before Signature

- Date: 2026-12-13
- Stage: Review
- Title: Whole-project review before Signature
- Model / effort: gpt-6.3-astra / high
- Why: Check cross-feature behavior, operating limits, submission evidence and the first judge experience before continuing Signature.
- Codex features used: Repository inspection, GitHub connector, PowerShell, in-memory synthetic Python and TypeScript probes, Git and workspace editing.
- What was asked: Review main through #24, use #25 only as context and record prioritized findings without changing implementation or tests.
- What was produced: [Review and coverage](../docs/REVIEW-2026-12-12.md) with reproduced false merges, provider call counts, evaluation counterexamples and release follow-ups.
- Commits / PR: [Whole-project review](https://github.com/Ath-12/engram/commit/e6967c3) · [resolution status](https://github.com/Ath-12/engram/commit/78951ac) · [PR #26](https://github.com/Ath-12/engram/pull/26).
- Resolution follow-up (gpt-6.2-sol / low): [Resolution status](../docs/REVIEW-2026-12-12.md#resolution-status) records all 17 findings against merged changes through PR #35, including the three intentionally deferred follow-ups.

**Reviewed.** Main at `4f8c2bb`. Targeted source and documentation review of AGENTS, handover, architecture, decisions, backlog, data, problem, all three ADRs, READMEs, environment example, package and workspace configuration, CI, bootstrap and migrations 0001–0012, core, MCP, dream, scripts, eval, web entry point, evidence and screenshot inventory. Checked descriptions and inline thread listings for merged PRs #1–24 (zero inline threads returned), commit messages and trailers, and open #25 for context only. Ran local synthetic merge and scoring probes plus the ignore check.

**Not reviewed yet or not exercised.** No exhaustive line-by-line audit, historical blob or screenshot pixel review, independent model-session verification, vulnerability testing, disposable Postgres replay, full test suites, hosted quota measurements, deployed visitor session or model cutover. No private corpus, live providers or Neon access. SQL and integration-test findings rely on committed source and assertions.

- My judgement: I asked for a whole-project review by Astra 6.3 High before spending my free quota reset, so I could spend it on the highest-value fixes. It found two must-fix problems (merges that ignored scope, and runaway provider calls) and twelve should-fix items. Most of them are fixed in later pull requests, with failing tests first. Three polish items are deferred on purpose.
- Screenshot:

## 2026-12-13 — T15 real-library contradictions test

- Date: 2026-12-13 (evidence recorded)
- Stage: Test
- Title: Record the T15 real-library dream runs
- Model / effort: gpt-6.2-sol / low for evidence recording. Atharva ran the checks.
- Why: Record the observed behavior after applying migrations `0013` and `0014`.
- Codex features used: Workspace editing and Git.
- What was asked: Record Atharva's reported real-library results.
- What was produced: Atharva applied migrations `0013` and `0014` to Neon from this branch and ran `pnpm dream` four times. Run 1 failed after 20 attempts. The cause was not investigated. Run 2 published 215 notes with 29 attempts and 0 deferred. Runs 3 and 4 were stable with 0 attempts. `pnpm contradictions:list` showed no open contradictions.
- Commits / PR: [PR #25](https://github.com/Ath-12/engram/pull/25).
- My judgement: I applied 0013 and 0014. The first dream failed, the next three published 215 notes, and the contradiction list was empty.
- Screenshot: [Real-library contradictions test](screenshots/2026-12-12_test_real-library-contradictions.png)

## 2026-12-13 — Getting started and schema documentation

- Date: 2026-12-13
- Stage: Document
- Title: Update Engram setup and the first synthetic run
- Model / effort: gpt-6.2-sol / medium
- Why: Give new readers a reproducible run with citations and both token baselines, and make the storage guide the source for the current schema.
- Codex features used: Source and review inspection, workspace editing, PowerShell, Git, and disposable PostgreSQL with pgvector.
- What was asked: Address review findings S1, S7, S12, N1 and N2 with documentation and comments only. Correct the stage list, verify all three checks, and create a local commit.
- What was produced: Linked setup guides to the migration ledger through `0014`, documented the synthetic quickstart, updated handover and current design decisions, dated T14 synthetic and human verification, and corrected the stage list. The T14 judgement text was preserved.
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The storage suite exercised a populated dream upgrade, 51 dream storage tests, synthetic evaluation, nonempty and empty MCP search, citations and token proof, and source retirement.
- Commits / PR: Local documentation commit on `codex/docs-fixes`, based on `df4a019` · [PR #28](https://github.com/Ath-12/engram/pull/28)
- My judgement: I asked for this after the whole-project review found stale migration numbers and no quickstart. Codex made the changes. I have not yet followed the quickstart myself on a clean checkout.
- Screenshot:

## 2026-12-13 — Cited phrase recall and synthetic miss trace

- Date: 2026-12-13
- Stage: Test
- Title: Reject negated and wrong-unit phrase matches
- Model / effort: gpt-6.2-sol / medium
- Why: A correctly cited note could receive full credit while explicitly negating the expected claim or using a different unit. Earlier records also lacked a stage-by-stage miss trace and a consistent per-build evaluation record.
- Codex features used: Source inspection, PowerShell, Git, Vitest, a fake distillation provider, and disposable PostgreSQL with pgvector.
- What was asked: Address S2, S3, and S10 with synthetic data, keep the frozen set, report cited phrase recall, trace an actual synthetic miss without note text, and add recent build records.
- What was produced: Scorer v2 rejects the tested negation and wrong-unit cases. Historical scores retain their v1 label. The PR template and build ledger record available measurements or why they are missing. The [miss trace](../docs/EVAL-MISS.md) follows the source citation and distilled claim through automatic routing, the shortlist, and final rank. It records only the published legacy aggregates and unknowns for G21.
- Verification: On the old scorer, all four negative regression cases incorrectly earned full credit. On v2, all 16 eval unit tests passed, including exact, wrong-citation, and paraphrase controls. `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The synthetic miss was sixth in the shortlist and sixth after reranking. The fixture covered 2/3 queries with 50% cited phrase recall@5 and 1/1 empty check passing.
- Commits / PR: Local test commit on `codex/eval-honesty`, based on `df4a019` · [PR #29](https://github.com/Ath-12/engram/pull/29)
- My judgement: The whole-project review showed the eval gave full credit to a negated claim and mixed up percentages with dollars. All four cases earned credit before the fix and zero after. The rank-six miss is synthetic. The real G21 miss is still unexplained, and my real recall is unchanged until I rerun on real data.

## 2026-12-13 — Grounded merge subjects and scope

- Date: 2026-12-13
- Stage: Build
- Title: Require grounded evidence for duplicate merges
- Model / effort: gpt-6.2-sol / high
- Why: A provider that repeats an incorrect equivalent verdict could hide distinct advice behind one searchable merge.
- Codex features used: Repository inspection, PowerShell, Git, workspace editing, Vitest, pytest, the stdio bridge, a loopback fake provider, and disposable PostgreSQL with pgvector.
- What was asked: Address M1 and M2 from the December 12 review. Reuse T15 grounding, keep grounded paraphrases, prove the regression failing-first, and verify partial publication under the shared attempt limit. Use only synthetic fixtures and commit locally.
- What was produced: Both equivalent replies must agree on grounded subjects and scope, including within one source. Migration `0015` advances the verdict cache to policy 5 and preserves the existing publication and lineage during upgrade. The decisions log records the risk of incomplete or selectively quoted evidence.
- Regression evidence: The verdict-only unit test failed on the old worker. With an always-equivalent fake, both the same-source Acorn/Birch pair and the cross-source new-orders/renewals pair published one searchable result each. Both now keep two searchable originals with their citations. Grounded paraphrases still merge. A cached policy-4 acceptance was retained as history and the worker rechecked and rejected the pair under policy 5.
- Shared attempt budget: A 28-pair mixed fixture hit exactly 120 outbound attempts during confirmation. The run published 20 completed decisions with both merges and contradiction flags. The interrupted pair and seven unchecked pairs had no stored decision. The next run used 16 attempts for those eight pairs alone and finished with 14 merges and 14 flags.
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The worker passed 54 unit and 54 storage tests, including populated `0014` → `0015` upgrade, role grants, and search parity. Verification used disposable Postgres and fake providers.
- Commits / PR: Local build commit on `codex/merge-scope`, based on `df4a019` · [PR #27](https://github.com/Ath-12/engram/pull/27)
- My judgement: The judgement for this change is in the P19 grounded merge review entry, because the review changed the design.
- Screenshot:

## 2026-12-13 — P19 grounded merge review

- Date: 2026-12-13
- Stage: Review
- Title: Review PR #27 grounded merges and the shared dream budget
- Model / effort: gpt-6.2-sol / high
- Why: Verify that policy 5 protects separately scoped and separately attributed advice while preserving upgrade and retrieval behavior.
- Codex features used: Source review, GitHub Actions inspection, PowerShell, Vitest, pytest, disposable PostgreSQL with pgvector, loopback fake providers, and in-memory mutation checks.
- What was asked: Review `codex/merge-scope`, reproduce defects using synthetic data, assess the acceptance checks, and push one evidence-only Review commit.
- What was produced: Changes requested at `a9ec612aefca5353e2b053e96132974d82bd4401`. Each false merge below published one searchable result with two citations and hid the two independently eligible originals. Each stored an `equivalent` policy-5 verdict.

### Must fix

1. Complete scope can be omitted or selectively quoted. The fake twice returned `none stated` for Acorn's new-orders-only versus renewals-only notes. It also twice quoted only `online orders` for Cedar's India-only versus Canada-only notes. Both pairs merged. A rerun with the fake switched to reject made zero provider calls and kept the Acorn merge via the cache. Require evidence that covers the actual qualifications before allowing automatic publication. [Scope validation](https://github.com/Ath-12/engram/blob/a9ec612aefca5353e2b053e96132974d82bd4401/workers/dream/dream/contradictions.py#L17-L33)
2. A shared incidental name can stand in for the claim's subject. The fake quoted `Relay` twice for notes describing Elm's and Birch's respective use of Relay. Both passed the text-presence check and merged. Require evidence that identifies the subject of the advice, and keep the originals searchable when the subject is ambiguous. [Subject validation](https://github.com/Ath-12/engram/blob/a9ec612aefca5353e2b053e96132974d82bd4401/workers/dream/dream/merges.py#L50-L58)

### Should fix

- Exercise misleading evidence and disagreeing positive verdicts. The existing always-equivalent fake still supplies accurate subjects and scopes. All 54 worker unit tests passed after removing the check that the second verdict matches the first. A focused probe holding the evidence fixed and flipping the verdict from `equivalent` to `incompatible` rejected on the reviewed code and accepted with that check removed. [Fake provider](https://github.com/Ath-12/engram/blob/a9ec612aefca5353e2b053e96132974d82bd4401/scripts/storage/dream-checks.mts#L523-L535) · [Confirmation check](https://github.com/Ath-12/engram/blob/a9ec612aefca5353e2b053e96132974d82bd4401/workers/dream/dream/contradictions.py#L45-L57)

### Nit

- The budget comment still refers to grounding calls. Claim replies now carry grounding evidence, and confirmation repeats the claim request. [Budget comment](https://github.com/Ath-12/engram/blob/a9ec612aefca5353e2b053e96132974d82bd4401/workers/dream/dream/contradictions.py#L10-L13)

### Acceptance

| Check | Result | Evidence |
| --- | --- | --- |
| Merge safety | Fail | Three false merges reproduced. A genuinely equivalent scoped paraphrase still merged and kept both citations. |
| Budget cap | Pass | Mixed fixture made exactly 120 attempts and committed 20 decisions. Eight pairs stayed undecided. The rerun made 16 attempts for those pairs. |
| `0014` → `0015` | Pass | Populated upgrade preserved snapshot, merge, lineage, two policy-4 verdicts and a resolved flag. The in-flight run became stale. Reapply was a no-op. |
| Search parity | Pass | The frozen search fixture matched, including rankings, citations, routing, counts and both baselines. |
| Role grants | Pass | The exact-head suite checked the three runtime roles and denied forbidden writes, truncation and dream functions to search. |
| Secrets in output | Pass | Success and provider-failure streams omitted synthetic DB credentials, API key, note, source label and absolute path with child-process and HTTP debugging enabled. |
| Mutation coverage | Partial | Unit tests caught removing subject matching, scope matching and repeated evidence. Storage caught 121 attempts. The unit suite missed removing only the repeated-verdict guard. |

- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. Storage included 54 dream tests. Reproductions and storage checks used isolated disposable PostgreSQL fixtures and synthetic inputs. Docker data, dependencies and temporary files were on E:. Neon was untouched.
- Review fixes (`gpt-6.2-sol / medium`): After merging the docs and eval updates from `origin/main`, all three new storage regressions failed on policy 5. Acorn's omitted scope, Cedar's partial scope and the Elm/Birch shared Relay quote each published one result where two originals were expected. Under policy 6, all three keep both original texts and citations searchable. The scoped paraphrase still merges.
- Validation changes: The bridge requires verbatim claim sentences, named subjects and arrays of complete qualifiers. The worker verifies subject roles and explicit scope against each original note, compares normalized qualifier sets and abstains when it cannot ground the evidence. Migration `0015` switches the staging, publication and cache policy to 6. Synthetic policy-4 and policy-5 acceptances remain inspectable and cannot authorize a policy-6 merge. Migrations `0001`–`0014` are unchanged.
- Mutation proof: Removing only the verdict-match guard caused the new identical-evidence, changed-verdict case to fail. All four confirmation cases passed after restoring it. The budget comment now distinguishes worker pair limits from bridge HTTP attempts.
- Fix verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. Storage included 58 dream tests, the populated upgrade, exact search parity and the 120-attempt budget check. An earlier concurrent unit run failed in MCP. The isolated MCP tests and the full unit rerun passed. All database verification used disposable PostgreSQL with synthetic data and fake providers.
- Commits / PR: [Reviewed code](https://github.com/Ath-12/engram/commit/a9ec612aefca5353e2b053e96132974d82bd4401) · [PR #27](https://github.com/Ath-12/engram/pull/27) · [Reviewed-head CI](https://github.com/Ath-12/engram/actions/runs/49022961357).
- My judgement: Review found three false merges, and each one hid both original notes from search. I approved stricter rules and had old merge decisions checked again before using it on my real library.
- Screenshot: [Real-library grounded merges](screenshots/2026-12-13_test_real-library-grounded-merges.png)

## 2026-12-13 — P19 real-library grounded merges test

- Date: 2026-12-13
- Stage: Test
- Title: Record the real-library grounded merges test
- Model / effort: gpt-6.2-sol / low for evidence recording. Atharva ran the checks.
- Why: Verify whether the two earlier false merges return in the real library under policy 6.
- Codex features used: Screenshot inspection, workspace editing, Git, and GitHub PR and CI tools.
- What was asked: Record Atharva's reported migration, dream runs, contradiction check and judgement.
- What was produced: Atharva applied migration `0015` to Neon from `codex/merge-scope` and ran `pnpm dream` twice. Run 1 failed. The cause was not investigated. Flag for S9 because the first run after a migration has failed on the last two PRs. Run 2 read 215 notes, staged 215, published 215, deferred 0 and made 22 attempts. `pnpm contradictions:list` showed no open contradictions. The two earlier false merges did not return.
- Commits / PR: [Policy 6 fix](https://github.com/Ath-12/engram/commit/7e0c40ec32f65cf60532f0a5c7c7b69975fa33b5) · [PR #27](https://github.com/Ath-12/engram/pull/27).
- My judgement: Review found three false merges, each hiding both originals from search: two different qualifier sets passed as matching, and a shared name passed as the subject. I approved a stricter plan with complete qualifier sets and subject-bearing sentences, and policy 6 so old acceptances are rechecked. After the fix I applied 0015 to my real library and ran dream twice. The first run failed and I have not investigated why; this has now happened after each recent migration. The second published all 215 notes with nothing deferred and no merges, so the two earlier false merges did not return. I have not tested a real genuine duplicate under the stricter rules, so I do not yet know whether it merges too little.
- Screenshot: [Real-library grounded merges](screenshots/2026-12-13_test_real-library-grounded-merges.png)

## 2026-12-13 — Revision-safe corrections and neutral claim labels

- Date: 2026-12-13
- Stage: Build
- Title: Address review findings S4 and S8
- Model / effort: gpt-6.2-sol / medium
- Why: A resumed correction could retire its predecessor before the replacement was searchable, and hosted claim checks could disclose identifying source labels.
- Codex features used: Plan approval, workspace editing, PowerShell, Git, and disposable PostgreSQL with fake provider requests.
- What was asked: Prove the S4 regression failing first, protect correction publication without a migration, disclose hosted label sharing, and add an off-by-default neutral-label option with tests.
- What was produced: Before the fix, `pnpm test:storage` failed with `Missing expected rejection` when a resumed correction had an active vector from an old revision. After the fix, it rejected publication without exposing vector values, preserved predecessor search and both token baselines, and published once after the fixture restored the matching vector. A loopback fake provider received the imported filename and manual label with default settings, then received pair-local aliases with neutral labels enabled. The worker tests covered shared aliases, confirmation payloads, and verdict cache separation. Updated the privacy disclosure and `.env.example`.
- Verification: `pnpm test`, `pnpm lint`, and `pnpm test:storage` passed. The unit check needed permission to create its Windows junction fixture. Storage used synthetic data, fake providers, and disposable PostgreSQL on E:.
- Commits / PR: Local `codex/revision-and-privacy` commit `fix: guard correction publication and add neutral claim labels` · [PR #30](https://github.com/Ath-12/engram/pull/30)
- My judgement: The whole-project review found that a resumed correction could retire its predecessor while the replacement was invisible to search, and that hosted claim checks send source labels and file names. I approved a guard inside the publication transaction and an opt-in neutral-label setting, off by default. Review found no must-fix issue and one unclear CLI message, which is fixed. I did not run this against my real library: it needs a mismatched embedding that my data does not have, so it is covered by synthetic tests only.
- Screenshot:

## 2026-12-13 — Review revision-safe corrections and neutral claim labels

- Date: 2026-12-13
- Stage: Review
- Title: Review S4 and S8 on PR #30
- Model / effort: gpt-6.2-sol / high
- Why: Verify the correction publication boundary and inspect the actual claim-check requests in both label modes.
- Codex features used: Source and GitHub inspection, in-memory test probes, disposable PostgreSQL, and a loopback fake provider.
- What was asked: Review without code edits, reproduce the defects with synthetic data, verify the acceptance cases, and publish only review evidence.
- What was produced: Reviewed `5a554ad`. Substituting the parent publication code into the same fixture retired the predecessor and left search with zero notes. The rejection assertion then failed as expected. The PR head preserved the predecessor and passed the recovery and replay checks.

| Acceptance check | Result |
| --- | --- |
| Stale active vector with an inactive current vector | Pass. The correction was rejected, the replacement stayed staged, and the predecessor stayed searchable. Both token baselines and the library revision stayed the same. The core diagnostic and CLI formatter omitted fixture vector values. |
| Restore current vector and replay | Pass. The correction published the staged source, switched search to the replacement, and advanced the library revision once. A further replay performed no inference. |
| Neutral labels, IDs, and confirmation | Pass. The loopback fake provider captured the initial and confirmation HTTP requests in each mode. Both neutral requests carried aliases in place of the synthetic filename and manual label. Source IDs were absent and claim text was preserved. Worker tests verified alias reuse for a shared source. |
| Cache separation and default | Pass. PostgreSQL held two distinct digests for the same pair. Replays in neutral mode and explicit off mode made zero provider attempts. With the setting absent, the filename and manual label were sent in both requests. |
| Privacy disclosure | Pass. The disclosure matches the label and claim-text fields captured at the provider. Source text is sent in chunks during distillation. |

- Must fix: None.
- Should fix: `scripts/source-correct.mts:102` replaces the actionable core embedding-mismatch diagnostic with a generic instruction to retry the same arguments. The formatter reproduced that message from the real fixture rejection. Until the staged vector is repaired or the matching embedding configuration is restored, those arguments reach the same guard. Surface a fixed mismatch-specific diagnostic that gives the recovery prerequisite and remains free of vector values.
- Follow-up: The real Postgres rejection first failed the exact CLI-output assertion on the generic retry message. The formatter now names the matching active embedding prerequisite and keeps only the safe staged-source summary. The assertion excludes raw vectors, paths, and extra IDs by matching the full message.
- Nit: None.
- Verification: The augmented storage suite and 48 focused worker tests passed. PostgreSQL was disposable, with its Docker disk on E:. Test inputs were synthetic and requests went to fake providers. [Build-head CI](https://github.com/Ath-12/engram/actions/runs/49032253110) passed.
- Commits / PR: [Reviewed commit](https://github.com/Ath-12/engram/commit/5a554ad484f86e795321c82a31b11a375a17170e) and [draft PR #30](https://github.com/Ath-12/engram/pull/30).
- My judgement: Review found no must-fix issue and one unclear CLI message, which was fixed. I did not run this against my real library.
- Screenshot:

## 2026-12-13 — T16 named brains

- Date: 2026-12-13
- Stage: Build
- Title: Publish stable named brains in the dream cycle
- Model / effort: gpt-6.3-astra / high
- Why: Organize the library into searchable topics while preserving note evidence, retrieval accounting and the last successful publication.
- Codex features used: Plan Mode, local source inspection, GitHub comparison, PowerShell, patch editing, failing-first tests, disposable PostgreSQL with pgvector, fake providers, MCP stdio and mutation checks.
- What was asked: Cluster stored vectors, preserve brain IDs, cache labels by evidence digest and share the 120-attempt budget. Verify retirement, merges, contradictions, routing, both baselines, atomicity and least-privilege upgrades. Commit locally and stop before pushing.
- What was produced: HDBSCAN in the existing E: worker venv, original-ID overlap matching, TypeScript label validation, cached names, temporary names for deferred labels, and [migration 0016](../db/migrations/0016_named_brains.sql). The snapshot includes final canonical centroids. Live routing still reflects eligibility changes immediately. No bootstrap rerun was needed for the populated 0015 upgrade.
- Failing first: Four clustering tests failed on the missing module, label validation initially failed seven checks, and the disposable post-dream routing assertion returned Inbox instead of Outreach. Two further provider tests exposed acceptance of a Unix path and an embedded null. All passed with the implementation.
- Stable-ID mutation: Removing overlap matching in an isolated copy changed the grown group's ID from `00000000-0000-0000-0000-000000000002` to `4abf4fba-5a8b-5a45-a21f-63fa87ca9f51`. The original matching test passed after restoration.
- Publication mutation: Removing the previous-publication comparison from an isolated migration copy let an older run succeed instead of becoming stale. After isolating generated brain names between fixtures, exactly two competing-run tests failed and 58 passed. With the guard restored, all 60 storage pytest cases passed.
- Verification: `pnpm lint`, `pnpm test` and `pnpm test:storage` passed. The Windows junction fixture needed a run outside the sandbox. Two synthetic topics and a 215-vector synthetic library exercised clustering. The mixed budget fixture used 120, then 3, then 0 attempts. MCP stdio verified names, counts, metadata privacy, intact citation labels and explicit search. Frozen routing and token parity passed across publication and retirement with library/brain totals of 12,000/6,000 and 8,000/2,000. The frozen fixture was unchanged.
- Limits: Synthetic data, fake providers and disposable Postgres only. No Neon apply, private corpus access, real provider calls or new private P4 recall score. Clustering thresholds remain provisional.
- Commits / PR: This local `feat(dream): publish stable named brains` commit on `codex/engram-named-brains` from `fe65ad7`. No push or PR at the time of the local Build entry · [PR #31](https://github.com/Ath-12/engram/pull/31)
- Reconciliation follow-up (2026-12-20): The named-brain implementation and review fixes merged in [PR #31](https://github.com/Ath-12/engram/pull/31) on December 13.
- My judgement: I wanted notes grouped into named topics instead of one long list. Review found that file names could appear in brain names, so I had that fixed before I used it on my real library.
- Screenshot:

## 2026-12-13 — T16 named brains review

- Date: 2026-12-13
- Stage: Review
- Title: Review stable brain IDs, label privacy and publication
- Model / effort: gpt-6.2-sol / high
- Why: Verify that the new clustering and naming preserve searchable memory, stable brain links and source privacy.
- Codex features used: Source and GitHub inspection, independent fixture probes, temporary PostgreSQL with pgvector, loopback fake providers, and MCP stdio.
- What was asked: Review draft PR #31 against the named-brain acceptance cases, reproduce defects with synthetic data, and publish review evidence only.
- What was produced: Reviewed `db414dc76568c3237a1cc2916d8ceba92535adbb`. Hold for label privacy. The three-way identity case also needs attention before promising continuity for arbitrary splits or combinations.

- **Must fix — Identifier disclosure in brain names.** The worker sends selected note excerpts verbatim. I seeded two plain source labels, one shaped like a CSV filename, a Markdown filename in the note text, and a source UUID from the synthetic database. The label requests contained those strings with neutral labels both on and off. A fake provider echoed the plain source label, CSV filename and UUID as names. All three persisted and were returned as `brain.name` by MCP `list_brains` and `get_brain`. The bridge rejects common text-file extensions but accepts these outputs. Redact known source identifiers from naming inputs and validate generated names against them before publication or cache reuse. Keep legitimate source references in citations. [Excerpt selection](https://github.com/Ath-12/engram/blob/db414dc76568c3237a1cc2916d8ceba92535adbb/workers/dream/dream/clustering.py#L69-L74) · [Bridge validation](https://github.com/Ath-12/engram/blob/db414dc76568c3237a1cc2916d8ceba92535adbb/scripts/dream.mts#L50-L61).
- **Should fix — Three-way changes lose every immediately preceding ID.** I published one 18-note brain and an independent six-note control in disposable Postgres. Moving two six-note subgroups onto separate synthetic vector axes produced three brains, none with the original ID. Restoring the original vectors combined them and revived the historical ID, leaving all three immediately preceding IDs empty. The control stayed stable through both changes, and a 12/6 two-way split and recombination preserved the dominant ID. At 6/18 overlap, every candidate is below the documented 0.50 Jaccard cutoff, which divides shared membership by the union. Define and test a deterministic survivor rule for multi-way changes if continuity is expected in those cases. [Matching rule](https://github.com/Ath-12/engram/blob/db414dc76568c3237a1cc2916d8ceba92535adbb/workers/dream/dream/clustering.py#L41-L65).
- **Nit:** None.

| Acceptance check | Result |
| --- | --- |
| IDs, small library and noise | Reversing input preserved IDs and label keys. One addition preserved both named IDs. All seven notes in a small library stayed in Inbox, and the noise note stayed there after two topics formed. Two-way continuity passed. Three-way continuity failed. |
| Privacy and MCP metadata | Normal MCP names, IDs, counts, and scoped note pages agreed. The adversarial echo case exposed three identifiers in names. Citations retained source labels as expected. |
| Cache and shared attempt budget | A fully processed unchanged run made zero requests. Two fake providers recorded 94 primary and 26 fallback HTTP requests, including retries and naming. One label completed at the cap and the other resumed. The run sequence was 120, 3, then 0 attempts. |
| Centroids and lifecycle | Independent normalized means from stored vectors agreed across three destinations within `1.9e-8` per component. Last-note retirement removed automatic routing to the empty brain and left it available by ID with zero notes and zero scoped baseline. Merge withdrawal restored supported originals, and correction retired the predecessor and made the replacement searchable. |
| Publication failures | A second label failure and a forced failure after centroid insertion each preserved the published pointer, brain names, assignments, labels and centroids. Retrying after removing the database fault published both labels. The suite also verified competing-run rejection. |
| Upgrade and role grants | Populated `0015` → `0016` applied without rerunning bootstrap, preserved the prior publication, lineage and verdicts, marked the in-flight run stale, and replayed as a no-op. The dream role could stage via its function. Direct writes and search-role execution were denied. |
| Search and token baselines | Frozen rankings, citations, routing and tokens matched before and after publication. Retirement passed the frozen lifecycle comparison with the existing contradiction visibility exception. Whole-library and searched-brain totals were 12,000/6,000 before retirement and 8,000/2,000 afterward. |

- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed on the reviewed code. Storage included 60 worker checks and used disposable Postgres on E:. All fixtures were synthetic and all provider calls went to fakes. Neon was untouched.
- Fix follow-up: The original code failed the new three-way ID assertion and made two naming requests where the privacy regression expected four, accepting one unsafe echo per cluster. Naming now redacts known identifiers before taking the 400-character excerpts. The local bridge rejects unsafe responses through the existing provider retry path, and the worker treats unsafe cached names as misses. Migration `0017` keeps verified import-relative paths in an insert-only table for the app. The dream input function reads the paths for redaction. Older imports still use their stored filenames and recognizable paths in note text. Claim-check settings and citation labels retain their existing behavior.
- Identity follow-up: The first pass still matches Jaccard overlaps of at least 0.50. The second pass awards remaining overlaps one-to-one by the share of each previous brain's members, with ties settled by previous UUID and sorted original-note membership. Regressions cover reversed inputs, a 12/6 split and recombination, and a published 18-note brain splitting into three groups of six and recombining alongside an unchanged control brain.
- Privacy regression: Both naming modes retried echoed synthetic source labels, CSV filenames, source UUIDs, and paths. Poisoned cache entries caused fresh naming requests. The captured HTTP requests omitted those identifiers, and MCP `list_brains` and `get_brain` returned safe names. A worker test also proved that name disambiguation avoids adding an identifier in a suffix.
- Fix verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed, as did all 69 focused Python unit tests. The Windows workspace rerun used one Vitest worker. A temporary local launcher option extended the storage worker watchdog after it timed out under host load. All 61 worker storage cases and the remaining storage and stdio checks finished. Tracked timeouts were unchanged. All database and provider verification used synthetic fixtures, disposable Postgres, and fake providers.
- Commits / PR: [Reviewed commit](https://github.com/Ath-12/engram/commit/db414dc76568c3237a1cc2916d8ceba92535adbb) · [Draft PR #31](https://github.com/Ath-12/engram/pull/31) · [Passing reviewed-head CI](https://github.com/Ath-12/engram/actions/runs/49081868552).
- Reconciliation follow-up (2026-12-20): The linked Neon screenshot groups raw note_brain_memberships rows (156, 20, 18, 15, 7 and 5 = 221). Current searchable eligibility is filtered separately, and the raw membership count is larger than the reported publication count. The reported dream published 215 searchable notes. The screenshot does not establish an Inbox count among those 215.
- My judgement: Review found that source labels, file names or ids inside a note excerpt could become brain names, and that three-way splits lost brain ids. Both were fixed failing-first. I applied 0016 and 0017 to my real library and ran dream. The six brains I read in the Neon console have sensible topic names and none shows a file name or id. 156 of my 215 notes still sit in Inbox because the clustering settings are provisional, so I do not yet know whether they are too strict. Unchanged reruns make zero provider calls.
- Screenshot:

## 2026-12-13 — T16 real-library named brains test

- Date: 2026-12-13
- Stage: Test
- Title: Record the real-library named brains test
- Model / effort: gpt-6.2-sol / high for evidence recording. Atharva ran the real-library checks.
- Why: Verify named brain publication, visible labels, and provider reuse on the real library.
- Codex features used: Screenshot inspection, evidence editing, and GitHub PR and CI tools.
- What was asked: Record Atharva's reported Neon migration and dream run, verify the supplied screenshot, and update PR #31.
- What was produced: Atharva applied migrations `0016` and `0017` to Neon from `codex/engram-named-brains`. He reported that `pnpm dream` succeeded with 215 notes read, 215 staged, 215 published, and zero provider attempts. The Neon SQL editor screenshot groups raw membership rows by brain: Inbox with 156 rows and five topic-style names with 20, 18, 15, 7, and 5 rows. The visible brain names show no file names or IDs.
- Commits / PR: [Reviewed fixes](https://github.com/Ath-12/engram/commit/cdbafb49cbfac98292cf21b18a32743d91dbad7d) · [PR #31](https://github.com/Ath-12/engram/pull/31).
- Reconciliation follow-up (2026-12-20): The screenshot shows six raw membership counts (156, 20, 18, 15, 7 and 5 = 221), rather than current searchable-note counts. The reported successful dream published 215 searchable notes.
- My judgement: I applied the migrations, ran the dream and queried the brains: Inbox plus five topic-style names. The counts in my screenshot are raw memberships (221), not the 215 searchable notes.
- Screenshot: [Real-library named brains](screenshots/2026-12-13_test_real-library-named-brains.png)

## 2026-12-13 — T17 deterministic 3D coordinates

- Date: 2026-12-13
- Stage: Build
- Title: Publish stable 3D note coordinates with the dream snapshot
- Model / effort: gpt-6.2-sol / high
- Why: The dashboard needs one stable map point per searchable canonical note in a published dream run.
- Codex features used: Plan Mode, source inspection, PowerShell, an isolated Windows Python venv, failing-first pytest, disposable Postgres with pgvector, synthetic provider fixtures, and in-memory SQL mutations.
- What was asked: Pin and verify CPU-only UMAP, align subsequent layouts, handle tiny and degenerate libraries, and publish through migration `0018` with a restricted read path and immediate retirement filtering.
- What was produced: The worker lays out stored canonical vectors and reuses exact coordinates on unchanged inputs. The map exposes snapshot IDs and finite XYZ values through `engram.current_note_layout`. Merged notes use one point and restored originals inherit their merge's point until the next successful run.
- Failing-first evidence: Seven layout tests failed on the missing layout module and four storage cases failed on the missing coordinate view. The Windows Python 3.13.6 preflight installed `umap-learn==0.5.12` in a disposable E: venv. Package inspection found zero Torch or GPU packages, and two fresh processes returned identical finite XYZ values.
- Mutation checks: Removing the previous-publication guard let an older run replace the winning snapshot. Removing live eligibility from the coordinate view left a retired point visible. Each isolated mutation failed its targeted storage assertion. Both assertions passed with the original SQL.
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The 70 dream storage cases covered a populated upgrade from `0017`, read-only grants, complete finite layout coverage, merge and retirement behavior, rollback and expiry, and an unchanged named-brain rerun with identical coordinates and zero provider calls. Tests used synthetic data, disposable Postgres and fake providers.
- Commits / PR: Local Build commit on `codex/engram-coordinates` · [PR #33](https://github.com/Ath-12/engram/pull/33)
- My judgement: I wanted the map to stay in the same place after each dream. Review found that adding a duplicate could move unrelated notes, so I had that fixed before I used it on my real library.
- Screenshot:

## 2026-12-14 — T17 deterministic 3D coordinates review

- Date: 2026-12-14
- Stage: Review
- Title: Review stable map coordinates and atomic dream publication
- Model / effort: gpt-6.2-sol / medium
- Why: Verify map stability, lifecycle visibility, and retrieval parity before the draft is ready to merge.
- Codex features used: Source review, GitHub draft and head verification, PowerShell, disposable PostgreSQL with pgvector, synthetic inputs, and a fake provider bridge.
- What was asked: Review exact reruns, append alignment, degenerate inputs, merge and retirement behavior, map access, migration, atomicity, and retrieval parity. Push the review evidence only.
- Must fix: Adding an equivalent note with a lower UUID and an independent note moved two unrelated existing points by 1.5598 layout units each. The equivalent note became the merge representative. `workers/dream/dream/layout.py:91` keeps surviving anchor XYZ only if all previous representatives survive. Preserve the pin for surviving notes whose vectors are unchanged and cover this append case in the storage suite.
- Should fix: Qualify the zero-provider acceptance condition for a library with deferred work. Ten unchanged identical vectors kept all ten XYZ triples exactly equal, but the second run made five fake claim checks (40 on the first run, 45 cumulative). This is the existing deferred-work behavior in `build_snapshot`; a fully processed unchanged rerun made zero calls.
- Nit: None.

| Acceptance check | Result |
| --- | --- |
| Rerun and edge inputs | Exact XYZ equality and zero provider calls after work was complete. Empty, singleton, and ten identical vectors published successfully. |
| Append and alignment | The real UMAP unit test kept all existing points fixed when the canonical set only grew. The database probe failed when the append changed a merge representative and two unchanged points moved. |
| Merge and retirement | One point per merged result. Retirement hid a point immediately, and a surviving original inherited the withdrawn merge's XYZ on the same publication. |
| View and upgrade | `engram_search` received precisely `run_id`, `note_id`, `brain_id`, `x`, `y`, `z` and only `SELECT` on the view. The populated `0017` → `0018` upgrade preserved publication, lineage, and verdicts, marked the in-flight run stale, and reapplied as a no-op. |
| Atomic publication | Rollback, expiry, and parallel publication preserved a complete visible snapshot. The expiry trigger delayed publication after inserting coordinates. The competing run became stale and left zero layout rows. |
| Search and token baselines | Frozen routing, ranks, citations, and accounting matched. Whole-library and searched-brain totals were 12,000/6,000 before retirement and 8,000/2,000 after it. |

- Verification limits: `pnpm lint`, eight focused layout unit tests, and all 70 stock dream storage tests passed, as did the CLI, grant, and provider-budget storage checks. The stock storage command hit a Postgres connection timeout afterward. Frozen parity passed in a separate disposable run with a longer test-only connection timeout. The workspace unit rerun reported Windows subprocess failures in existing source and contradiction CLI tests. All database inputs were synthetic and every provider was a test fake. Neon was untouched.
- Fix follow-up: The new storage regression made a lower-UUID duplicate eligible and added one independent note. It verified that the duplicate became the merge representative, then failed on both unrelated notes' exact XYZ values before the fix. The worker now restores the previous XYZ for every surviving note with an unchanged vector after aligning new and changed points.
- Provider follow-up: The map docs specify that the layout itself makes zero provider calls and that a fully processed unchanged dream run makes zero calls. The deferred-work fixture now checks exact XYZ equality while the second run finishes five deferred claim checks and again on the fully processed third run, which makes zero calls. This assertion already passed before the pinning fix.
- Follow-up local verification: Lint, all 77 dream unit tests, and both focused regressions passed. The full workspace unit run hit Windows subprocess timeouts in existing source-correction and MCP tests. The full storage run hit the Windows worker watchdog without reporting an assertion failure. Both storage runs used disposable pgvector databases and fixture providers.
- Commits / PR: [Reviewed code](https://github.com/Ath-12/engram/commit/632e41185170b30e02ab671d4281544535a734b1) · [Draft PR #33](https://github.com/Ath-12/engram/pull/33).
- My judgement: Review found that when a duplicate became the new merge representative, two unrelated points on the map jumped. Existing points must not move unless their notes change, so that was fixed failing-first. I applied 0018 to my real library, ran dream twice, and read the point count in the Neon console: 215 points for 215 notes. I have not looked at the map yet because the web app does not exist, so I cannot say yet whether the layout looks sensible.
- Screenshot:

## 2026-12-14 — T17 real-library coordinates test

- Date: 2026-12-14
- Stage: Test
- Title: Record the real-library coordinate count
- Model / effort: gpt-6.2-sol / medium for evidence recording. Atharva ran the real-library checks.
- Original trailer record: `5881d3d` records Stage: Document, gpt-6.2-sol / medium for evidence recording; the real-library activity is recorded as Test.
- Why: Verify that the published layout includes a point for every searchable note in the real library.
- Codex features used: Screenshot inspection, evidence editing, and GitHub PR and CI tools.
- What was asked: Record Atharva's Neon migration and dream runs, verify the supplied screenshot, and update PR #33.
- What was produced: Atharva reported applying migration `0018` to Neon from `codex/engram-coordinates` and running `pnpm dream` successfully twice. The Neon SQL editor screenshot shows `engram.current_note_layout` returned 215 points for his 215 searchable notes.
- Commits / PR: [Reviewed fix](https://github.com/Ath-12/engram/commit/c1290497504d9cae832c498e7e8d6ed0a2dbbaf4) · [PR #33](https://github.com/Ath-12/engram/pull/33).
- My judgement: I applied 0018 and ran the dream on my real library. It gave 215 coordinate points, matching my 215 searchable notes.
- Screenshot: [Real-library coordinate count](screenshots/2026-12-13_test_real-library-coordinates.png)

## 2026-12-14 — T19 dashboard search and token proof

- Date: 2026-12-14
- Stage: Build
- Title: Show ranked memory search, citations, and token proof in the dashboard
- Model / effort: gpt-6.2-sol / high
- Why: Give a judge a short path from a sample task to cited notes, inline disagreements, and both token comparisons.
- Codex features used: Plan Mode, workspace editing, the GitHub connector, offline production build, disposable pgvector, Playwright Chromium, and MCP stdio.
- What was asked: Implement the approved dashboard search and brain counts, an isolated read-only demo, and a map route backed by T17 coordinates. Keep ingest on the CLI and MCP. Capture synthetic desktop and mobile screenshots.
- What was produced: The dashboard displays routed and ranked results, citations, disagreements, and token proof. `/map` reads the published point count through core. Lint, unit tests, storage checks, and the offline production build passed. Chromium matched the dashboard search payload to MCP on disposable Postgres, verified that demo search added no history, and captured both screenshots. Synthetic cited phrase recall@5 was 50% on a fixture with one intentional miss. The private P4 evaluation remains unrun.
- Commits / PR: `feat(web): add memory search and token proof dashboard` on `codex/engram-web` · [PR #34](https://github.com/Ath-12/engram/pull/34)
- My judgement: The first version Codex built was a conventional search dashboard with the token proof, not the 3D brain map I had in mind. I decided to keep it as the secondary page and make the 3D map the landing page in the next task. Review found no must-fix issue and one slow-request weakness on the search endpoint, which is fixed. I have only seen the demo on synthetic data in screenshots; I have not yet run it against my real library.
- Screenshot:

## 2026-12-14 — P21 web server boundary review

- Date: 2026-12-14
- Stage: Review
- Title: Review the P21 web server boundary at `ab7d2b7`
- Model / effort: gpt-6.2-sol / medium
- Why: Verify the private and demo retrieval boundaries before the web PR advances.
- Codex features used: Source review, loopback production probes, offline build, disposable pgvector, Playwright Chromium, and real MCP stdio with fixture embeddings.
- What was asked: Review server boundaries and publish an evidence-only commit on the draft PR. Use synthetic inputs, disposable Postgres, and fake providers for reproduction.
- What was produced: The offline build and storage checks passed. Browser and MCP search payloads matched on the synthetic fixture. Client assets, HTML, HTTP errors, and application output passed the credential and path canary checks. Method checks returned 405 for GET, HEAD, PUT, PATCH, and DELETE. The 501-character input returned 400, the oversized body returned 413, and the demo returned 429 with `Retry-After` after 30 admissions in the test window. Demo search left history unchanged. The MCP call wrote normal history. Private web still calls the default logged core path by inspection, with live private embedding outside this synthetic review. The map selects only run, note and brain IDs and XYZ and renders a point count.
- Must fix: None.
- Should fix: Add a request-body read deadline in `apps/web/app/_server/search-request.ts:52`. A single partial chunked POST to the loopback production app stayed pending for 15 seconds and received its response after the body was completed. The size cap controls bytes while the handler has no read deadline of its own.
- Fix follow-up: The stalled-stream regression received 400 after closing the test stream before the fix. With the fix it receives the fixed 408 error at five seconds and verifies cancellation. The production server also returned 408 on an unfinished chunked POST. The 4 KiB cap still returns 413 for oversized input.
- Nit: None.
- Commits / PR: Reviewed `ab7d2b7` on [draft PR #34](https://github.com/Ath-12/engram/pull/34).
- My judgement: The review found that a half-sent request could hold the server. I merged after that was fixed and CI was green.
- Screenshot:

## 2026-12-14 — T20 interactive 3D brain map

- Date: 2026-12-14
- Stage: Build
- Title: Add the interactive brain map to the Engram dashboard
- Model / effort: gpt-6.2-sol / high
- Why: Make it possible to explore published brains spatially and open the evidence behind an individual memory.
- Codex features used: Plan Mode, workspace editing, Git, the GitHub connector, disposable pgvector, the offline production build, and Playwright Chromium.
- What was asked: Make the 3D galaxy the landing page, keep search and token proof as a secondary page, and use published note positions. Load note details on selection through core with the same request safeguards as search. Include keyboard and screen-reader navigation, reduced motion, mobile touch, and synthetic desktop and mobile evidence. I described my concept to ChatGPT, and it generated the prototype HTML file that I used as a visual reference.
- What was produced: The Three.js galaxy, an accessible list, on-demand note evidence, and map search with both token baselines. The repo UI skill records the prototype palette, glow, typography, and motion. Regression tests cover the 4 KiB request limit, five-second body deadline, demo throttling, and fixed public errors. The browser verified highlighting, pinch zoom, note inspection, keyboard focus restoration, path redaction, WebGL fallback, and a changed brain assignment after synthetic dream publication. The split renderer was 134,589 bytes gzip. At 215 synthetic notes, the 95th-percentile frame interval in headless Chromium was 16.7 ms on desktop and 16.8 ms in mobile emulation. [Desktop galaxy](screenshots/2026-12-14_build_t20-desktop-galaxy.png) · [Mobile note inspection](screenshots/2026-12-14_build_t20-mobile-note.png)
- Verification: `pnpm lint`, `pnpm test`, `pnpm --filter @engram/web build:offline`, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` passed. The synthetic Chromium run used disposable Postgres.
- Design pass: The full-bleed galaxy adds floating glass panels, collision-aware labels, and navigation from brains through source satellites to notes. Notes keep one primary placement, and the inspector links to other active sources. Protected close-up excerpts and node labels redact paths as `(local file)`. Chromium verified desktop and touch navigation, secondary-source jumps, reduced motion, and source visibility after publication. [Desktop overview](screenshots/2026-12-14_build_t20-design-desktop-galaxy.png) · [Focused brain](screenshots/2026-12-14_build_t20-design-focused-brain.png) · [Mobile note](screenshots/2026-12-14_build_t20-design-mobile-note.png)
- Design-pass performance: At 215 synthetic notes, desktop Chromium p95 frame interval fell from 133.4 ms to 33.4 ms as quality moved from tier 3 to tier 0. Mobile emulation measured 33.4 ms initially and 33.3 ms after settling at tier 2. All effects remained enabled. Desktop missed the 22 ms adaptation target and was slower than the first T20 baseline of 16.7 ms p95. Renderer and effects transferred 137,961 bytes gzip against the 200 KiB budget.
- Design-pass verification: `pnpm lint`, `pnpm test`, `pnpm --filter @engram/web build:offline`, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` all passed. Storage and browser checks used synthetic data and disposable pgvector.
- Commits / PR: `771d2ac` and `feat(web): deepen the interactive galaxy` on `codex/engram-map` · [PR #35](https://github.com/Ath-12/engram/pull/35)
- My judgement: I wanted a 3D galaxy, not a plain dashboard. I described the concept to ChatGPT, which generated a prototype HTML file, and gave it to Codex as a visual reference. Codex wrote the application code.
- Screenshot:

## 2026-12-14 — T20 brain map review

- Date: 2026-12-14
- Stage: Review
- Title: Review the interactive brain map at `321308f`
- Model / effort: gpt-6.2-sol / medium
- Why: Verify the map's disclosure boundaries, note lifecycle, accessibility, and renderer budget before merge.
- Codex features used: Source review, synthetic HTTP probes, disposable pgvector, Chromium, and the offline production build.
- What was asked: Review the draft map PR, reproduce defects with synthetic data, classify findings, and push only review evidence.
- What was produced: Lint, tests, disposable Postgres storage checks, Chromium dashboard and map checks, and the production build with TCP blocked passed. The initial map and map search responses omitted note text. The excerpt endpoint accepted up to 32 unique IDs, applied redaction before the 60-character cap on recognized paths, rechecked the live primary source, shared its 30-request allowance with note details, and returned fixed 400, 429 and 503 responses with `no-store`. Note inspection rechecked visibility. Fresh map responses had deterministic primary placement and excluded withdrawn sources. The dream fixture verified merged placement. Demo search wrote zero retrieval history rows. Chromium fetched seven scripts on `/search` and zero renderer chunks. The map renderer measured 137,961 bytes gzip against a 204,800-byte limit. Reduced motion and the WebGL-disabled list fallback passed. Verification used synthetic fixtures and local infrastructure.
- Must fix: `apps/web/app/_server/redact-local-paths.ts:8` misses an absolute Windows path next to an inline field label in synthetic note text. Both the close-up excerpt and the single-note response returned the path. Require a regression case on both endpoints.
- Should fix: `apps/web/app/brain-map.tsx:25` leaves the lazy renderer import unhandled. Aborting only its JavaScript request in Chromium produced a chunk-load error and removed the list controls. Keep the list usable when the renderer download fails.
- Should fix: `apps/web/app/brain-map.tsx:475` keeps rendering the original map snapshot after the server reports a note is unavailable. In Chromium, a list that was open before a source retirement still showed the withdrawn source after inspection returned 404. A reload removed it. Refresh the map when inspection shows that its snapshot is stale.
- Fix follow-up (gpt-6.2-sol / medium): All three regressions failed first on `a518482`. Both note endpoints exposed unspaced inline paths, aborting only the renderer chunk removed the list, and a real 404 left the withdrawn source visible. After the fixes, both endpoints passed all ten quoted and bare Windows drive, POSIX, UNC, and file URL cases. The excerpt retained the expected text after redacting before its 60-character cap. Chromium verified that the renderer failure leaves search, list navigation, and note inspection usable. It also verified that a 404 removes the withdrawn source and a surviving note still opens in the same document. `pnpm lint`, `pnpm test`, the offline production build, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` passed. Database checks used synthetic data and disposable loopback Postgres.
- Nit: None.
- Commits / PR: Reviewed [`321308f`](https://github.com/Ath-12/engram/commit/321308f4160999126d2fd3e170d49b8e050f0c54) on [draft PR #35](https://github.com/Ath-12/engram/pull/35). Verdict is hold for path redaction.
- Reconciliation follow-up (2026-12-20): The path redaction and the two accompanying regressions were fixed by [cbbe7cd](https://github.com/Ath-12/engram/commit/cbbe7cd); the Close-button fix followed in [b776550](https://github.com/Ath-12/engram/commit/b776550). [PR #35](https://github.com/Ath-12/engram/pull/35) merged on December 14 after passing final CI.
- My judgement: I wanted a 3D galaxy of brains. The first version Codex built was a plain dashboard, so I gave it a prototype I had ChatGPT generate as a visual reference, and Codex rebuilt the landing page as the map with brains, source files and notes. Review found an absolute file path that could leak into a note excerpt, a list view that disappeared if the renderer failed to load, and a stale source that stayed after a note was withdrawn. All three were fixed failing-first. I then ran the map against my real library on my own machine: it opens real notes with their transcript and passage, and it looks the way I imagined. A Close button wrapped onto two lines and was fixed. The 3D labels and links are still plain and could be polished later.
- Screenshot:

## 2026-12-14 — T20 real-library map test

- Date: 2026-12-14
- Stage: Test
- Title: Inspect real notes in the private map
- Model / effort: gpt-6.2-sol / low for evidence recording and browser coverage. Atharva ran the real-library test.
- Why: Verify that the map opens real notes with their supporting evidence.
- Codex features used: Evidence editing and Playwright Chromium.
- What was asked: Record Atharva's private-mode test and verify the Close button at desktop and mobile widths.
- What was produced: Atharva reported running the map locally in private mode against his real library of 6 brains and 215 notes. Clicking a source and then a note opened the real note text, its transcript source, and its passage location. The only console warning or error he reported was the pg `sslmode` warning. The inspector now gives Close a minimum width and keeps its label on one line. The Chromium check covers both desktop and mobile widths using synthetic data.
- Commits / PR: [PR #35](https://github.com/Ath-12/engram/pull/35).
- My judgement: I ran the map locally on my real library and opened real notes with their source and location. The Close button needed a fix.
- Screenshot: [Real-library note inspection before the Close button fix](screenshots/2026-12-14_test_real-library-map.png) · [Additional real-library map screenshot](screenshots/2026-12-14_test_real-library-map_2.png)

## 2026-12-14 — T22 public synthetic demo

- Date: 2026-12-14
- Stage: Build
- Title: Package the signed-out Engram judge demo
- Model / effort: gpt-6.2-sol / medium
- Why: Let a judge explore the galaxy, run live preset searches, compare both token baselines, and inspect source citations using a separate synthetic library.
- Codex features used: Plan Mode, the Engram UI skill, workspace editing, Git, disposable pgvector, the local MiniLM model, official Neon and Vercel documentation, and Playwright Chromium.
- What was asked: Seed a deterministic synthetic demo through Engram’s pipelines, ship server-only preset vectors, enforce read-only access, document exact Neon and Vercel setup, and verify the production browser flow. Provisioning must be safe to rerun and keep credentials out of output. Commit locally before any push.
- What was produced: The fixture seed published six named brains, 121 searchable notes from 12 fictional sources, one active merge with two source citations, one open disagreement, and finite map coordinates. Six presets use bundled server-side vectors. The demo login uses read-only transactions and search skips retrieval history. The Vercel runbook specifies `engram_demo`, `engram_demo_owner`, `engram_demo_web`, and the manual ingress rule. The existing migrations cover the schema.
- Verification: `pnpm lint`, `pnpm test`, the offline production build, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` and `ENGRAM_DEMO_E2E=1` passed. The smoke verified rerun-safe seed and role setup, credential-free provisioning output, denied writes, zero retrieval history, application rate limits, source IDs against the fixtures, and the signed-out galaxy, search, token proof, and note citation. The demo build traces excluded the local embedding runtime. All database checks ran against disposable Postgres.
- Commits / PR: Local Build commit on `codex/engram-demo`, based on `a0d7b97`. Deployment and a public URL check are pending the manual runbook · [PR #36](https://github.com/Ath-12/engram/pull/36)
- Reconciliation follow-up (2026-12-20): The synthetic demo was published; see the [December 15 Ship entry](#2026-12-15--public-engram-demo) and the public URL checks recorded in [PR #42](https://github.com/Ath-12/engram/pull/42). Managed-host provisioning was handled in [PR #37](https://github.com/Ath-12/engram/pull/37).
- My judgement: I chose a separate database with only synthetic data and a read-only login, so the public demo never touches my library.
- Screenshot:

## 2026-12-14 — T22 public demo review

- Date: 2026-12-14
- Stage: Review
- Title: Review the public demo isolation and runbook
- Model / effort: gpt-6.2-sol / medium
- Why: Verify the safeguards before a public deployment.
- Codex features used: GitHub PR lookup, Git inspection, disposable loopback pgvector, PowerShell, production Next.js, and Playwright Chromium.
- What was asked: Review the draft demo PR against the seed target and fixture allowlist, database permissions, connection fallback, retrieval history, preset search, rate limits, provisioning, runbook, and banners. Push only review evidence.
- Verdict: Hold deployment for the seed host check and database write privileges.
- Must fix: `scripts/demo/config.mts:20` validates the URL authority hostname but passes the full URL to `pg`. The installed driver allows query options to override that hostname. `verifyDemoTarget` checks the database name, owner, and login after connecting and cannot distinguish hosts with the same identifiers. The seed and owner CLI should validate the effective destination before connecting.
- Must fix: `scripts/demo/provision.sql:38` checks relation, database, and schema privileges, but the provisioned web login retained `EXECUTE` on PostgreSQL's large-object creation function in the fresh disposable database. Engram table writes are denied, while the login can still create persistent database objects through PostgreSQL's large-object interface. Include function privileges in the read-only guarantee. [PostgreSQL large-object functions](https://www.postgresql.org/docs/17/lo-funcs.html)
- Should fix: `apps/web/app/page.tsx:15` omits the synthetic banner when map data is unavailable. The production smoke with a missing demo URL showed the map error without a banner, while `/search` still displayed it.
- Nit: None.
- Runbook scope: Replayed bootstrap, `demo:migrate`, `demo:seed`, two `demo:provision` runs, and the reader query in order on a fresh disposable database with the documented database and role names. The local administrator preinstalled pgvector, and the local replay used SQL equivalents of the interactive password prompts. Managed Neon TLS and pooling and the published Vercel rule are unverified. [Neon pgvector setup](https://neon.com/docs/extensions/pgvector) · [Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` and `ENGRAM_DEMO_E2E=1` passed. All database checks used synthetic data and disposable loopback PostgreSQL.

| Acceptance check | Result |
| --- | --- |
| Seed target and source allowlist | Literal wrong name and host refused. The effective host check fails review. A synthetic source outside the manifest was rejected without changing the source count. |
| Fixture privacy | Read all 12 source files and the manifest. The text is fictional and contained no apparent private material. |
| Reader access, fallback, and history | Engram table writes denied. Large-object creation privilege remains. With the demo URL absent, search returned 503 and made zero connections to the loopback `DATABASE_URL` canary. Retrieval history stayed empty after searches. |
| Presets and arbitrary input | All six presets returned results. Server code passes only query labels to clients. Browser HTML, search API responses, and static scripts passed the vector canary check. Unlisted input returned 400. |
| Rate limits | Search, note detail, and source labels returned 429 in the production smoke. Hosted WAF enforcement remains unverified. |
| Provisioning and runbook | Provisioning reran without changing the password or printing credentials. The local runbook replay read 121 notes. |
| Banners | Both pages showed the banner with healthy data. The map omitted it on the unavailable-data screen. |

- Commits / PR: Reviewed [`8317bd0`](https://github.com/Ath-12/engram/commit/8317bd0d2160404c4b3c61f7bd329f5b6a346420) on [draft PR #36](https://github.com/Ath-12/engram/pull/36).
- Fix follow-up (2026-12-15, gpt-6.2-sol / medium): The regression tests first accepted the `host` and `hostaddr` overrides, found the database reader and its search role could create and write synthetic large objects, and found the synthetic banner missing from the map error screen. The connection guard now compares the destination parsed by `pg` before connecting, rejects unapproved connection parameters, and preserves the post-connect database, owner, and login checks. The administrator script revokes large-object function grants in `engram_demo`. Owner provisioning remains idempotent and refuses effective write privileges. The disposable replay confirmed both roles received `42501` for create and write operations after the revocations and the reader still returned 121 notes. The unavailable demo map now renders the banner.
- Deployment constraint: The revised runbook requires a PostgreSQL superuser for the database-scoped revocations. Standard Neon disallows these revocations, so provisioning fails the read-only check there. Verification used synthetic data and disposable loopback PostgreSQL. [Neon built-in function privileges](https://neon.com/docs/manage/database-access#built-in-function-privileges)
- Fix verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` with `ENGRAM_WEB_E2E=1` and `ENGRAM_DEMO_E2E=1` passed. The production smoke covered the unavailable map, successful preset search, throttling, and zero retrieval history. The demo published six brains and 121 notes from 12 synthetic sources. No managed database or hosted deployment was used.
- Reconciliation follow-up (2026-12-20): The demo was subsequently published; see the [December 15 Ship entry](#2026-12-15--public-engram-demo). The signed-out public URL and preset search were exercised in PR #42. This establishes public availability, while the exact hosted TLS, pooling and firewall settings were outside this review.
- My judgement: I wanted a public demo that cannot expose any of my own notes, so the plan uses a separate synthetic database, fictional fixtures, a read-only login, preset queries with server-held vectors and rate limits. Review found two must-fix problems: the seed's host check could be fooled by connection options, and the read-only login could still create large objects. Both were fixed failing-first, and the banner now stays on the map's error screen. I have not deployed it yet, so Neon TLS, pooling and the Vercel firewall rule are unverified; that is recorded separately once I do it.
- Screenshot:

## 2026-12-15 — Managed-host public demo provisioning

- Date: 2026-12-15
- Stage: Build
- Title: Add explicit managed-host mode to public demo provisioning
- Model / effort: gpt-6.2-sol / medium
- Why: Standard Neon administrators cannot revoke the built-in large-object grants. The isolated Free plan demo is synthetic and can be reseeded if storage is exhausted.
- Codex features used: Source inspection, failing-first tests in disposable loopback PostgreSQL 17 with pgvector, local lint and tests, Git, and GitHub pull request and CI tools.
- What was asked: Add an explicit opt-in, preserve the existing isolation checks, set and verify the reader's role-level read-only default, document the Neon runbook and accepted risk, and publish a draft PR.
- What was produced: `ENGRAM_DEMO_MANAGED_HOST=1` for `pnpm demo:provision`, a single warning about the remaining grants, a catalog check that rejects a conflicting database-specific reader override, the managed-host runbook, and a decision entry. Existing demo data came from the checked-in fictional fixtures.
- Failing-first evidence: With large-object grants still present, strict provisioning refused the non-superuser fixture and left no reader role behind. Before the implementation, the explicit opt-in also exited with the large-object revocation error, failing the new success assertion.
- Verification: `pnpm lint`, `pnpm test`, and the focused public demo storage fixture passed. Managed provisioning succeeded and warned once while large-object grants remained. A fresh reader login and its search transaction were read-only by default. Invalid connections, owner and reader roles, unsafe grants, and a conflicting reader override were refused. Strict provisioning still required the revocations. The signed-out production build and browser smoke served 121 searchable notes from 12 fictional sources. Neon TLS and managed-host behavior on Neon were outside this local verification.
- Commits / PR: [Managed-host provisioning](https://github.com/Ath-12/engram/commit/2cfa308) · [PR #37](https://github.com/Ath-12/engram/pull/37).
- My judgement: Neon does not give the superuser rights the strict setup needs. I chose to keep Neon and add an opt-in mode, accepting the documented storage risk.
- Screenshot:

## 2026-12-15 — Public Engram demo

- Date: 2026-12-15
- Stage: Ship
- Title: Publish the synthetic demo at [engram.builtbyatharva.com](https://engram.builtbyatharva.com)
- Model / effort: gpt-6.2-sol / high for recording Atharva's supplied evidence.
- Original trailer record: The Ship entry and screenshot were first recorded by `08ddbda` (Stage: Build, gpt-6.2-sol / high) in PR #39; the deployment activity is recorded as Ship.
- Why: Make the synthetic demo publicly accessible.
- Codex features used: Evidence editing.
- What was asked: Link Atharva's supplied screenshot of the live demo.
- What was produced: This Ship evidence entry and screenshot link.
- Commits / PR: [Public demo PR #36](https://github.com/Ath-12/engram/pull/36) · [Managed-host provisioning PR #37](https://github.com/Ath-12/engram/pull/37) · [PR #39](https://github.com/Ath-12/engram/pull/39)
- My judgement: I created the Neon demo project, ran the migrate, seed and provision steps, and set up Vercel, the firewall rule and the domain. I checked the live galaxy and search myself.
- Screenshot: [Public demo](screenshots/2026-12-15_ship_public-demo.png)

## 2026-12-18 — Nightly synthetic demo dream

- Date: 2026-12-18
- Stage: Automate
- Title: Schedule the public demo dream in GitHub Actions
- Model / effort: gpt-6.2-sol / high
- Why: Refresh the public demo's brains, map, merges, and disagreements using the existing synthetic fixtures and worker.
- Codex features used: Source inspection, failing-first tests, disposable PostgreSQL, Git, and GitHub draft PR and CI tools.
- What was asked: Schedule and guard the demo-only job, document secret names and manual use, and verify the draft with regular PR CI.
- What was produced: A daily and manually dispatchable workflow with SHA-pinned actions and a guarded launcher that checks the target, fixture hashes, and published seed state before using the local fixture provider. Dream output contains statuses and counts.
- Failing-first evidence: Eight negative cases failed against the initial unguarded path, including the private database name, private host, and private fallback URL. All 17 demo connection tests passed after the guard was added.
- Verification: Lint, workflow formatting, and serial workspace tests passed. The nightly command refused a private database name, a private host, and a private fallback URL with a fixed status message. Disposable PostgreSQL published a fresh dream snapshot from 12 fictional sources, refused a run during demo setup, and refused a changed source hash without replacing the published snapshot. The signed-out demo smoke still passed. The nightly GitHub workflow was left undispatched.
- Prior Automate material: `engram-ui` is a repo skill for brain-map and note UI work. The preceding demo PR has a recorded `@codex review` request and response. [Prior review request](https://github.com/Ath-12/engram/pull/37#issuecomment-7711251885)
- Commits / PR: [Nightly workflow implementation](https://github.com/Ath-12/engram/commit/c115225) · [PR #38](https://github.com/Ath-12/engram/pull/38).
- Reconciliation follow-up (2026-12-20): After merge, [manual run #1](https://github.com/Ath-12/engram/actions/runs/50137848914) and [scheduled run #2](https://github.com/Ath-12/engram/actions/runs/50187425653) both completed successfully on `ab17fb0` (December 18 India time). The screenshot below records manual run #1.
- My judgement:I created the two repository secrets myself, pointing at the separate synthetic demo database and its exact pooled host, and never pasted their values anywhere. I asked Codex to review the PR, focusing on whether the job can reach any other database, leak a secret or be triggered from a fork, and it came back with a thumbs-up and no findings. The first live run happens after the merge, because the workflow is restricted to main. Its result goes into the Ship evidence.
- Screenshot: [Nightly demo dream](screenshots/2026-12-17_automate_nightly-demo-dream.png)

## 2026-12-18 — Final brain map UI polish

- Date: 2026-12-18
- Stage: Build
- Title: Polish the 3D galaxy, brain, source and note views
- Model / effort: gpt-6.2-sol / high
- Why: Atharva reported washed-out nodes, distant close-ups and a soft, jagged WebGL scene in the public demo.
- Codex features used: Approved implementation plan, the repository's `engram-ui` skill and knowledge-galaxy reference, failing-first Vitest tests, Playwright Chromium, disposable PostgreSQL, Git and GitHub draft PR and CI monitoring.
- What was asked: Reduce close-up glow, automatically frame brains and sources, improve drawing resolution and connection lines, polish glass panels and keyboard access, check mobile, and record screenshots at two desktop viewports.
- What was produced: Panel-aware bounding-sphere framing with a 12% margin and a 400 ms eased move (immediate with reduced or paused motion). Close-up bloom and nebula intensity are reduced, while the galaxy keeps its original glow. WebGL uses multisample anti-aliasing, screen-space Three.js lines, denser bloom targets and adaptive pixel-ratio caps of 2, 1.5, 1 and 0.75. Labels use collision checks and keyboard focus stays accessible. A first-frame loading status covers renderer initialization.
- Failing-first evidence: All three camera-fit tests failed against the original fit calculation (margin, panel offset and near-plane clearance). The corrected function passed all three and the additional mobile/desktop free-space test. The quality controller test verifies the initial and fallback caps.
- CI follow-up: [Run #88](https://github.com/Ath-12/engram/actions/runs/50196917213) passed lint, tests and the offline build, then failed in the mobile storage/browser check when a visible note label disappeared as its fetched excerpt changed the layout. The new regression reproduced a 62.4 px placeholder width against the required 144 px reservation and passed after the fix. Pending note labels now reserve the maximum excerpt width, and the touch check waits for a visible excerpt and taps it directly. A local SwiftShader rerun passed the mobile tap and then reached the demo's shared allowance during the independent withdrawn-source regression. Independent browser regression scenarios and the exact 30-request search-limit check now use fresh local production processes with the same synthetic fixture and unchanged production limits.
- Verification: `pnpm lint`, `pnpm test`, `pnpm --filter @engram/web build:offline`, and disposable `pnpm test:storage` with `ENGRAM_WEB_E2E=1` and `ENGRAM_DEMO_E2E=1` passed. Two parallel workspace reruns reported failures in the unchanged core and MCP packages without test details. The focused MCP suite and the final full `pnpm test` with `npm_config_workspace_concurrency=1` passed, as did the tracked-path check. The 215-note map check covered brain/source framing without manual zoom, visible-label collision checks, keyboard inspection, touch interaction and the 390 × 844 mobile note sheet. The final lazy renderer and effects were 145,652 bytes gzip. The final full local storage run using SwiftShader passed the direct tap, regression scenarios, exact search-quota test and disposable public demo checks, and regenerated all eight screenshots.
- Performance: With `ENGRAM_GPU_CHECK=1`, Chromium identified the actual NVIDIA GeForce GTX 1650 through ANGLE/D3D11. On the 215-note synthetic fixture, measured p95 requestAnimationFrame intervals (initial / settled) were 7.1 / 7.1 ms at 1440 × 960 (effective DPR 1), 7.0 / 7.1 ms at 390 × 844 with touch emulation (effective DPR 1.5), and 7.0 / 7.1 ms at 2560 × 1440 (effective DPR 2). Each retained the highest tier. These are browser frame intervals. A matching pre-change GTX 1650 performance run was unavailable.
- Software rendering limitation: The first hosted SwiftShader run measured 200 / 150 ms desktop and 83.4 / 33.4 ms mobile p95 (initial / settled), dropping from tier 3 to tier 0 at effective DPR 0.75 in both cases. The final local SwiftShader browser run measured 166.7 / 83.4 ms desktop (tier 0, effective DPR 0.75) and 83.4 / 33.4 ms mobile (tier 1, effective DPR 1). The adaptive fallback was exercised, but the software-rendered desktop remained slow. The follow-up only changes pending label layout in the production renderer, and the GTX 1650 result above was measured on the initial implementation head `08ddbda`.
- Visual comparison: The pre-change local captures from `ab17fb0` (retained in `.cache/web-evidence`) used the same fictional library, reduced-motion preference and device scale 2. Their drawing buffers were 2400 × 1350 and 3200 × 1800 at the original maximum ratio of 1.25. The original animated fallback could go down to 0.42 drawing-buffer pixels per CSS pixel, consistent with the reported 340p-like appearance at some viewport heights. The new captures show clearer continuous edges and distinct note cores against much darker close-up backgrounds. The original ceramic brain/source zoom indicators were 2.8× / 5.4×. The new ones are 24.6× / 26.6× at 1920 × 1080 and 25.3× / 27.3× at 2560 × 1440. Both final note captures open the same source and Passage 10 (Mallow Glaze needs a thin coat around the foot) as the baseline. The two independent fixture seeds have different generated positions and palette assignments, so this is a qualitative visual comparison. Close-up lines remain deliberately subtle and the smaller note cores can appear faint in downscaled images. Long excerpts still truncate and some labels are hidden when space is limited. Five of the six constellation labels are visible in both final overview captures. The live deployment's original drawing buffer and frame rate were not measured.
- Screenshot dimensions: All eight final captures were taken in Chromium using SwiftShader, static reduced motion, and device scale factor 2, against the disposable public demo with 121 notes from 12 checked-in fictional sources. Galaxy, brain, source and note at a 1920 × 1080 CSS viewport each have an actual 3840 × 2160 WebGL drawing buffer and 3840 × 2160 PNG. The same four views at a 2560 × 1440 CSS viewport each have a 5120 × 2880 WebGL drawing buffer and 5120 × 2880 PNG. Missing captures: none (8/8). The separate GPU performance measurements above used the actual laptop GPU.
- Review follow-up: The captures above record the Build implementation at `0bcfe26`, before the P2 static-motion quality fix. See [P2 review and verification](#2026-12-18--p2-static-motion-render-quality) for the revised reduced-motion drawing-buffer limits.
- Evaluation: The private P4 recall set, Neon, real sources and real providers were outside this synthetic-only UI verification.
- Commits / PR: [Initial implementation](https://github.com/Ath-12/engram/commit/08ddbda60ef97d179c03490d4615f6b08cd2f919) · [PR #39](https://github.com/Ath-12/engram/pull/39)
- My judgement: On the live demo the brains looked too bright, blurry and badly framed, so I asked for this change and checked the preview before merging. On my laptop, clicking a star still jumps without a visible animation. I left that open.
- Screenshot: 1920 × 1080 viewport — [Galaxy](screenshots/2026-12-18_build_brain-map-galaxy-1920x1080.png) · [Brain](screenshots/2026-12-18_build_brain-map-brain-1920x1080.png) · [Source](screenshots/2026-12-18_build_brain-map-source-1920x1080.png) · [Note](screenshots/2026-12-18_build_brain-map-note-1920x1080.png)
  2560 × 1440 viewport — [Galaxy](screenshots/2026-12-18_build_brain-map-galaxy-2560x1440.png) · [Brain](screenshots/2026-12-18_build_brain-map-brain-2560x1440.png) · [Source](screenshots/2026-12-18_build_brain-map-source-2560x1440.png) · [Note](screenshots/2026-12-18_build_brain-map-note-2560x1440.png)

## 2026-12-18 — P2 static-motion render quality

- Date: 2026-12-18
- Stage: Review
- Title: Bound the rendering cost of reduced and paused motion
- Model / effort: gpt-6.2-sol / medium
- Why: [Codex's P2 review on PR #39](https://github.com/Ath-12/engram/pull/39#discussion_r4973439901) found that static scenes could retain tier 3 and DPR 2 because they never enter the atmospheric frame-sampling branch.
- Codex features used: Inline PR review, `engram-ui` skill, failing-first Chromium regression using the checked-in 215-note synthetic fixture, local disposable PostgreSQL, Git and GitHub CI.
- What was asked: Fix the static-mode rendering cost using the smaller conservative approach while retaining sharp animated rendering.
- What was produced: Reduced and paused modes use a maximum desktop tier of 2 with DPR capped at 1.25 and a maximum mobile tier of 1 with DPR capped at 1. Any lower measured tier remains in effect. Motion changes resize the render targets and reset sampling windows. Normal motion restores the existing measured tier, starting at tier 3 with a DPR cap of 2 and retaining adaptive fallback. Static mode still draws on demand.
- Failing-first evidence: The browser check failed on `0bcfe26` at a 1440 × 960 viewport and device scale 2. It observed a 2880-pixel drawing-buffer width where 1800 was required. The fixed browser suite passed desktop and mobile drawing-buffer assertions, pause/resume transitions, and reduced-motion changes. At 1440 × 960 the initial static buffer is 1800 × 1200, and at 390 × 844 and device scale 1.5 the initial static buffer is 390 × 844. The same run observed normal desktop DPR 2 and mobile DPR 1.5, with SwiftShader subsequently adapting from tier 3 to tier 0 on both.
- Verification: `pnpm lint` and `pnpm --filter @engram/web build:offline` passed. Local `pnpm test` attempts exited in the recursive core runner without test details; the focused core run initially exposed a sandbox junction permission error. With junction permissions, all constituent suites passed directly (core 209, MCP 16, web 18, eval 16, dream 77, demo config 17). The first full storage attempt stopped in the unrelated dream pytest subprocess before the web check. The red and green browser runs therefore used the identical disposable web fixture in isolation, and the green run passed all dashboard/map regressions and the exact quota check. No Neon, private corpus or real providers were used.
- Screenshot context: The eight Build captures remain evidence of the previous implementation at `0bcfe26`. No new captures were requested for this review. At device scale 2 the corrected initial reduced-motion desktop buffer is 2400 × 1350 for the 1920 × 1080 viewport and 3200 × 1800 for the 2560 × 1440 viewport (calculated from the verified 1.25 cap). Normal motion can still start at the full 2× drawing buffer.
- Commits / PR: [PR #39](https://github.com/Ath-12/engram/pull/39)
- My judgement: I compared the Vercel preview with the earlier live page. It looks sharper and calmer inside a brain, and a brain or source opens framed without using the plus button. Codex's own review found one real problem (reduced-motion visitors on a weak GPU could not drop to lower quality), which was fixed failing-first. I decided to stop polishing here, because the result is good enough for submission.
- Screenshot:

## 2026-12-18 — Hybrid candidate selection

- Date: 2026-12-18
- Stage: Test
- Title: Preserve possible hybrid winners beyond the cosine shortlist
- Model / effort: gpt-6.3-astra / high
- Why: The P12 real-library cited phrase recall@5 of 0.00% was measured with only 2/16 frozen sources ingested, 2/30 queries covered, and the v1 scorer. This historical partial-coverage result cannot serve as a v2 baseline.
- Codex features used: Repository inspection, failing-first storage tests, synthetic embeddings, fake providers, disposable PostgreSQL with pgvector, paired timings, Git and GitHub Actions.
- What was asked: Improve retrieval without tuning the frozen golden queries. Give Atharva matching private v2 evaluation commands, show synthetic before and after results, and open a draft PR.
- What was produced: The kth cosine gives a lower bound on the score required to reach the top k. Search keeps each eligible note that could reach or tie that bound with full keyword coverage. The original weights, similarity cutoff, routing, citations, retrieval privacy, golden set and v2 scorer remain unchanged.
- Failing-first evidence: With search unchanged at [24721d1](https://github.com/Ath-12/engram/commit/24721d1c4901893491750b5194236be7f835c834), the new assertions failed at cosine rank 9 for k=2 and rank 21 for k=5. Both now rank first. Ordered results matched exhaustive reranking for k=1, 2, 5 and 20. A separate competing-centroid control still misroutes automatically, and explicit brain selection finds the answer.
- [Synthetic v2 results](../docs/EVAL-MISS.md#synthetic-v2-comparison): The cold-email, warranty and maintenance fixtures covered 5/9 queries. Cited phrase recall@5 rose from 3/6 (50%) to 4/6 (66.67%), covered recall from 3/5 to 4/5, and MRR from 0.50 to 0.67. Correct routing stayed 5/5 on covered queries and empty passes stayed 3/3. Only the maintenance fixture improved. The cited warranty answer remains sixth.
- Cost: The maintenance query fetched 20 candidates before and 21 after. A temporary local comparison alternated versions on the same synthetic database with five warm-ups and 101 measured read-only searches each. Median latency was 58.41 ms before and 57.96 ms after. This small fixture cannot establish a speedup. Dense brains may require fetching all qualifying notes.
- Verification: `pnpm lint`, `pnpm test`, `pnpm test:storage` and `node scripts/check-gitignore.mjs` passed. The initial sandboxed unit run failed to create a Windows junction. The full suite passed with junction permission. No private Neon, real library, real provider calls, new dependencies or schema changes. The private v2 before and after runs remain with Atharva.
- Commits / PR: [6db2cf3](https://github.com/Ath-12/engram/commit/6db2cf3095be6961bddad3507ea8d456cbe0e68e) · [Draft PR #40](https://github.com/Ath-12/engram/pull/40)
- Reconciliation follow-up (2026-12-20): The maintainer subsequently reported v2 runs on the base and PR head with unchanged library inputs, both covering 2/16 frozen files and 2/30 queries, with 0.00% cited phrase recall@5 and 0/3 empty checks passing. Exact measured commit hashes were not recorded in that report. These are partial-coverage private measurements; the full frozen-corpus evaluation remains pending. [Evaluation ledger](../eval/RESULTS.md).
- My judgement: I ran the v2 eval on my real library at the base and at the PR head, back to back with no library changes. Both show 2/16 frozen sources and 2/30 queries covered, 0.00% recall and 0/3 correct empty results, because only 2 of the 16 golden-set files are ingested. The real library can't show the improvement yet. On synthetic fixtures recall@5 rose from 50% to 66.67%, and notes previously cut off at ranks 9 and 21 now rank first. The Codex review found no issues. I'm merging on the synthetic proof and the exhaustive-ranking check, and the next step is to ingest the remaining frozen files for a real measurement.
- Screenshot:

## 2026-12-18 — v0.1.0 release preparation

- Date: 2026-12-18
- Stage: Ship
- Title: Verify the quickstart and prepare the v0.1.0 source release
- Model / effort: gpt-6.2-sol / high
- Why: Give a new user a reproducible first run and prepare a release whose claims follow the merged implementation and measured synthetic results.
- Codex features used: Repository and merged-PR history inspection, isolated Windows clone, disposable Docker PostgreSQL with pgvector, local embeddings, MCP stdio and client configuration checks, HTTP dashboard verification, lint, tests, Git and GitHub.
- What was asked: Restructure the README, test the quickstart from a clean clone, reproduce demo token proof locally, document limitations and release steps, prepare a changelog and draft release notes, and open a draft PR without merging or creating the release.
- What was produced: [README](../README.md), [changelog](../CHANGELOG.md), [draft v0.1.0 release notes](../docs/RELEASE-v0.1.0.md), corrected Windows model path and private dashboard startup documentation, an explicit evaluation TODO and the manual tag/release commands. The existing MIT license and all manifests are unchanged.
- Clean-clone verification: The fresh Windows clone used base `15919b7b9e2f591e639d97f994f7d24195fb4b26` (merged PR #40), Node `22.17.0`, pnpm `12.26.0`, CPython `3.13.6`, the existing E: model cache, and the repository's PostgreSQL image `pgvector/pgvector:0.8.7-pg17-bookworm`. The Docker disk image was verified on E:. The bootstrap SQL was executed using container `psql` with stdin, and disposable login passwords were set programmatically. `pnpm db:migrate` applied the schema through `0018_note_layout.sql`. `pnpm ingest --source-key quickstart-ceramics ceramics-field-notes.md` used the checked-in synthetic fixture provider, produced 11 cited notes from 12 chunks, and `pnpm dream` published 11 notes. The real stdio entrypoint listed all five advertised tools. `search_memory` and private `/api/search` returned the same five cited notes and identical token proof. The private `/` and `/search` routes returned HTTP 200. Claude Code's documented local-scope command returned Connected in an isolated configuration; Codex parsed the documented settings through the configuration override and `mcp get`. The actual protocol search was exercised directly through the MCP SDK.
- Failures and fixes: Corepack `0.33.0` attempted to load missing `bin/pnpm.cjs` from the downloaded pnpm package (which contained `bin/pnpm.mjs`); the already installed pinned pnpm completed install. Initial ingest was interrupted because the Windows model-cache path had a forward-slash drive-root separator. The local embedding smoke exposed the path validation error; switching to a native backslash path let ingest complete. The pinned Node/Next dev script failed with `--env-file-if-exists= is not allowed in NODE_OPTIONS`. Starting `pnpm --filter @engram/web exec next dev --hostname 127.0.0.1` with inherited settings worked. The wrapper command in the README initially failed when passed through nested cmd.exe quoting; it was rerun exactly in PowerShell with only the root `.env.local` supplying runtime settings and successfully served both routes and the cited search. No application changes were required for the documented workaround.
- Measured token proof: A second disposable database was bootstrapped and populated with `pnpm demo:migrate`, `pnpm demo:seed` and `pnpm demo:provision`. The seed verified six named brains, 121 searchable notes and 12 fictional sources. Started the demo with `pnpm --filter @engram/web exec next dev --hostname 127.0.0.1` using the provisioned demo reader. Submitted a JSON POST to `/api/search` with `{"query":"How are ceramic glazes tested in the fictional pottery studio?"}`. The response returned 695 tokens with `o200k_base`; whole-library baseline 5,765, saved 5,070 (87.94449262792715%, displayed as 87.9%); searched-brain baseline 1,006, saved 311 (30.91451292246521%, displayed as 30.9%). All six presets retrieved notes in their expected brains. The README uses this local measurement; a live-demo result was outside the test.
- Verification: `pnpm lint`, `pnpm test` (serial workspace execution), `pnpm test:storage` with `ENGRAM_WEB_E2E=1`, README/guide formatting, relative documentation links, `git diff --check` and `node scripts/check-gitignore.mjs` passed. The synthetic browser suite confirmed dashboard search, MCP parity, map boundaries and demo controls. Hosted CI is tracked on the release PR. The real-library evaluation was outside this task and has an explicit maintainer TODO. No Neon access, private sources, real provider calls, new dependencies or schema changes.
- Fresh-eyes check: The README now distinguishes the installed pnpm fallback, Windows cache paths, private scheduling and the measured demo-fixture result. The reader still needs to provision their own database and provider and supply configuration values locally. Host `psql` prompting and the Linux/macOS walkthrough were outside the Windows smoke; the exact bootstrap SQL and CLI workflow were exercised in disposable infrastructure. GitHub CLI release syntax was checked against its official manual; release publication remains with Atharva. The real-provider and Linux/macOS walkthrough and real-library v2 evaluation remain explicit TODOs.
- Commits / PR: [Release preparation](https://github.com/Ath-12/engram/commit/db2f3ec) · [PR #41](https://github.com/Ath-12/engram/pull/41).
- Reconciliation follow-up (2026-12-20): PR #41 merged on December 18. Its final evidence head [675815e](https://github.com/Ath-12/engram/commit/675815e) passed [CI run #96](https://github.com/Ath-12/engram/actions/runs/50267291552). The source release itself was still a maintainer publication step at the reconciliation date.
- My judgement: I asked for every claim to be verified against the repo, with no invented numbers. Codex ran the quickstart from a clean clone on disposable infrastructure and found three real setup problems (pnpm via Corepack, the Windows model-cache path, the Node 22.17 dev script), which it fixed or documented. It reproduced the demo token proof locally (695 tokens, 87.9% saved against the whole library). I read the README and confirmed that the real-library evaluation is left as a visible TODO until I measure it.
- Screenshot:

## 2026-12-18 — README showcase

- Date: 2026-12-18
- Stage: Document
- Title: Create a source-verified Engram showcase front page
- Model / effort: gpt-6.2-sol / high
- Why: Make the public repository easier to discover and understand while preserving the release README's verified setup, measurements, disclosures and limitations.
- Codex features used: Approved plan, GitHub repository and reference README inspection, original SVG design, Playwright Chromium, native Windows image encoding, link verification, documentation checks, Git and GitHub draft PR and CI tools.
- What was asked: Create a centered README header, badges, synthetic galaxy hero and optional demonstration GIF, technology links, benefits, FAQ, roadmap, Codex evidence link and repository social preview. Preserve the technical content and real-library evaluation TODO, and provide suggested About settings for the maintainer to apply.
- What was produced: [Showcase README](../README.md), [original constellation logo](../docs/assets/logo.svg), [14-second live synthetic demo walkthrough](../docs/assets/demo.gif) (six captured screens, 1200 × 800, 1,492,071 bytes) and [social preview](../docs/assets/social-preview.png) (1280 × 640). The hero and social preview use the December 18 synthetic fixture galaxy capture. All existing README content and commands from merged release PR #41 were preserved, including the two maintainer TODOs and both locally measured token comparisons. Unsupported Codex and pgvector Shields logo slugs use text badges.
- Verification: The public demo returned HTTP 200 and showed its synthetic read-only banner. The browser opened the Ceramic Glazes brain, a fictional source and a cited note, then ran the pottery preset and displayed both token baselines. Its live proof showed 690 returned tokens, distinct from the release-preparation local example of 695. All 45 unique local link and asset targets resolved, and all 36 unique external targets returned HTTP 200, including both workflow badges and the final Codex text badge. Verified SVG rendering at 96 px against light and dark GitHub background colors, GIF frame count, timing and dimensions, and social preview dimensions. README formatting, `pnpm lint`, all 354 synthetic/unit tests (serial workspace tests and root demo configuration tests), `node scripts/check-gitignore.mjs` and `git diff --check` passed. The initial sandboxed unit run failed on a temporary junction with `EPERM`; the full rerun passed with the filesystem restriction lifted. GitHub branch rendering and hosted CI are tracked on the PR.
- Evaluation: No new retrieval evaluation run for this documentation-only change. The existing release measurement and real-library v2 TODO remain visible. No private database, real source or real LLM provider was used. No application code, dependencies or migrations were changed.
- Commits / PR: [Showcase implementation](https://github.com/Ath-12/engram/commit/12d8489) · [maintainer judgement follow-up](https://github.com/Ath-12/engram/commit/74ef693) · [PR #42](https://github.com/Ath-12/engram/pull/42).
- Reconciliation follow-up (2026-12-20): PR #42 merged on December 18. The final evidence head [74ef693](https://github.com/Ath-12/engram/commit/74ef693) passed [CI run #98](https://github.com/Ath-12/engram/actions/runs/50291866054). The implementation-head [CI run #97](https://github.com/Ath-12/engram/actions/runs/50290205772) also passed. The supplied dark-theme README screenshot is linked below.
- My judgement: I asked for a showcase-quality README in the style of my TubeText repo and a popular trending repo, with the rule that every claim stays verifiable. I opened the rendered README in light and dark mode, checked the logo, badges and demo GIF, and confirmed the roadmap marks unbuilt features and the real-library evaluation is still a visible TODO. I'm merging it before the final evaluation numbers so that the repo looks right while I finish ingesting.
- Screenshot: [Rendered README showcase](screenshots/2026-12-18_document_readme-showcase.png)

## 2026-12-20 — Evidence reconciliation

- Date: 2026-12-20
- Stage: Document
- Title: Reconcile evidence against merged PR history and refresh the handover
- Model / effort: gpt-6.2-sol / medium
- Why: Resolve the approved factual and reference gaps from the read-only audit while retaining the historical record and maintainer judgements.
- Codex features used: Repository and GitHub history inspection, structured text reconciliation, exact judgement comparison, link checks, synthetic workspace tests, Git and GitHub draft PR and CI monitoring.
- What was asked: Clarify the synthetic credential regressions and raw brain-membership counts, add dated outcome follow-ups, replace deleted-branch and search links, record original trailer values and manual maintainer edits, attach the supplied showcase screenshot, and refresh the evaluation ledger, decision supersession label and handover.
- What was produced: Reconciled the [evidence log](EVIDENCE.md), [evaluation ledger](../eval/RESULTS.md), [decisions](../docs/DECISIONS.md) and [handover](../docs/HANDOVER.md). All 42 previously merged PRs now have direct references. The two reported private v2 results retain their partial coverage and missing exact measured SHA qualification. The existing supplied showcase screenshot is attached to its own entry. All historical judgement fields, including blanks, remain verbatim.
- Verification: `pnpm lint`, serial workspace tests and the root demo configuration tests (354 total), the tracked-path check and `git diff --check` passed. Tests used the existing synthetic fixtures. The judgement and reference checks verified all 65 preceding entries. No private source, database or real provider was accessed, and no application code, dependency or migration changed.
- Commits / PR: [Reconciliation commit](https://github.com/Ath-12/engram/commit/e7023f274c7c5f504dda64a58780fa4a81e57c8a) · [Draft PR #43](https://github.com/Ath-12/engram/pull/43), based on merged main at `9243f9c`.
- My judgement: I checked that the reconcile changes only docs and keeps my earlier judgements. Attribution wording and blank judgements are a separate PR.
- Screenshot:

## 2026-12-22 — Judgement attribution and screenshot redaction

- Date: 2026-12-22
- Stage: Document
- Title: Record maintainer judgements and redact screenshot identifiers
- Model / effort: gpt-6.2-sol / medium
- Why: Accurately attribute historical work and remove private database hostnames and source filenames from the current evidence screenshots.
- Codex features used: Git worktrees, GitHub pull request and Actions inspection, workspace editing, image inspection, and opaque pixel redaction.
- What was asked: Add dictated judgements to blank fields when consistent with PR history, correct three existing attributions, inspect all screenshots, and redact database hostnames and private source filenames in place.
- What was produced: Filled 16 of 17 supplied judgements verbatim and corrected the P4, P7 and P8 attributions. The T16 real-library judgement remains blank because the screenshot and PR #31 evidence show five topic-style names plus Inbox. Its six raw membership counts total 221, and the reported searchable publication was 215.
- Screenshot redaction (2026-12-22): Inspected all 52 existing PNGs. The following four were redacted with solid black pixel rectangles at their original dimensions and filenames.
  - [P14 dogfood](screenshots/2026-12-11_build_codex-uses-engram.png) — source filenames in citations.
  - [First real ingest](screenshots/2026-12-11_build_first-real-ingest.png) — database hostname and source filename, including wrapped command output.
  - [Real-library correction](screenshots/2026-12-12_test_real-library-correction.png) — local throwaway source filename in the citation and terminal.
  - [Real-library map](screenshots/2026-12-14_test_real-library-map.png) — source filename in the breadcrumb, inspector title and citation.
- Other potentially private details observed: Real-library note excerpts and names of people mentioned in them, brain topic names, search prompts, source keys, source and dream-run IDs, local directory paths, account display name, private project/database/branch labels, and citation locations remain visible. No plaintext passwords or API keys were observed. The previous image versions remain in Git history.
- Verification: Compared judgements with merged PR descriptions, commits and recorded outcomes, checked the image masks and original dimensions, and reviewed the evidence-only diff. Local tests and P4 evaluation were skipped for this documentation task, with verification delegated to hosted CI.
- Commits / PR: [Evidence commit](https://github.com/Ath-12/engram/commit/e050e251e9b892e6c6297898aa3a538c7c228ff5) · [Draft PR #44](https://github.com/Ath-12/engram/pull/44), based on fresh merged main at `8d6a47d`.
- My judgement: I reviewed the judgement lines before they were added and opened the four redacted screenshots. The older images stay in Git history, and I accepted that.
- Screenshot:


## 2026-12-22 — Dream partial provider failures and naming

- Date: 2026-12-22
- Stage: Build
- Title: Publish completed dream work despite partial provider failures
- Model / effort: gpt-6.2-sol / high
- Why: A malformed reply or service failure previously discarded all new pair checks, and short source labels could prevent valid topic names.
- Codex features used: Separate E: Git worktree, failing-first Vitest and pytest checks, disposable PostgreSQL, loopback fake HTTP providers, Git and GitHub pull requests.
- What was asked: Defer individual invalid outputs, stop provider requests on outages, publish completed work when a request succeeded, preserve the prior publication on an initial outage, report a fixed reason, and match source identifiers at word boundaries.
- What was produced: The bridge distinguishes invalid_output and provider_failed. The worker shares per-run provider state across pair classification and naming, caches completed pairs, uses unnamed temporary brains when necessary, and retains the original failure behavior when no provider request succeeded. A provider failure or exhausted attempt budget has a fixed CLI summary reason. The naming validator and excerpt redactor match identifier word boundaries while still covering filenames, paths, labels and IDs.
- Failing-first evidence: Three focused bridge tests failed on response classification, summary reason and AI matching inside Email. Five worker tests failed on invalid-pair recovery, outage recovery, invalid/failed labels and redacted Email excerpts. The corrected 25 bridge tests and 73 affected Python tests passed.
- Verification: Local pnpm lint, pnpm test, pnpm test:storage and git diff --check passed. The storage suite included 71 dream database tests and loopback cases for a 450-character rationale, a 429 after 20 successful requests, retrying only the uncached pair, an initial outage, and 16 notes with AI or Email source labels. Fixtures, dependencies, caches and Docker used E:. No Neon, real provider or private evaluation ran.
- Commits / PR: [Implementation commit](https://github.com/Ath-12/engram/commit/b14af9424a3efa17e063d16ee3a93cea1f542f33) · [PR #45](https://github.com/Ath-12/engram/pull/45).
- My judgement: I asked for this because one bad provider reply could throw away a whole night's dream work. Codex showed the failure with fake providers before fixing it. I have not run it on my real library yet; the final dream will be that check.
- Screenshot:

## 2026-12-22 — Expected-source retrieval evaluation

- Date: 2026-12-22
- Stage: Build
- Title: Measure cited source hits and provide a private answer worksheet
- Model / effort: gpt-6.2-sol / high
- Why: V2 requires exact lexical matches within a sentence or clause. Distillation paraphrases facts, so a correct retrieval can receive zero credit.
- Codex features used: Separate E: Git worktree, failing-first synthetic Vitest tests, source inspection, documentation and Git/GitHub.
- What was asked: Keep v2, the frozen queries and historical scores intact; report expected-source hit@5 for all answerable and covered queries; create a private worksheet per evaluation; explain limitations and update the migration diagnostic.
- What was produced: The new measure counts a query once if any top-five note cites an accepted source. The local CLI writes query IDs, queries, expected facts, note texts and blank answer checks to uniquely named ignored files in .cache/eval. Aggregate output and the ledger include the two new columns; older rows are marked not measured. The decision was recorded before the first full-corpus run, and the README retains the maintainer TODO.
- Failing-first evidence: The synthetic paraphrase test received undefined instead of source hit 1, and the private worksheet test failed because its writer did not exist. Both passed after implementation, along with all 18 evaluation tests. A wrong source and an accepted citation at rank six score zero; the existing v2 score remains zero for the paraphrase.
- Verification: Local pnpm lint, pnpm test, git diff --check and the Git-ignore probe passed. The CI-refusal test remained green; eval/golden.yaml and the v2 phrase-matching rule were unchanged. The synthetic storage expectations were updated for the new metrics and are covered by hosted CI. No private eval, Neon, real provider or local storage suite ran.
- Commits / PR: [Implementation commit](https://github.com/Ath-12/engram/commit/0789bd535005592ae803c69c81c1c7a89d7b7ffe) · [PR #46](https://github.com/Ath-12/engram/pull/46).
- My judgement: The old score needs the exact golden sentence, so good paraphrased notes score near zero. I approved adding source hits and a worksheet I mark by hand before my first full run, and kept the old score and golden set unchanged.
- Screenshot:

## 2026-12-22 — Small release fixes and handover

- Date: 2026-12-22
- Stage: Build
- Title: Report flagged imports and improve map rendering, redaction and inspector limits
- Model / effort: gpt-6.2-sol / high
- Why: Make incompletely distilled imports visible to the maintainer, keep a growing galaxy legible, preserve ordinary slash-word text, and prevent malformed inspection requests from consuming the shared quota.
- Codex features used: Separate E: Git worktree, failing-first Vitest checks, disposable PostgreSQL, Chromium screenshot-pixel analysis, repository engram-ui skill, offline Next.js builds, Git and GitHub.
- What was asked: Make four small code fixes and a documentation-only update as separate commits. Count flagged chunks in-memory, scale overview glow above twelve brains, retain lone slash words without extensions, charge only validated note and label requests with a 120/minute shared allowance, and update release documentation and handover.
- What was produced: Four focused fixes and tests, followed by a fifth documentation commit. The CLI reports this invocation's flagged chunks and warns that flagged passages were not retried after checkpointing. The MCP tool and correction CLI outputs retain their existing contract. The overview uses count-based core size, opacity and nebula intensity scaling; small libraries and all close-ups retain their previous values. The map redactor preserves slash commands and units while redacting paths. Note and label routes share 120 valid requests per process per minute, and preset search retains 30. The README documents Windows/Linux file-import support and macOS's current limitation. The architecture reflects the built dashboard and the frozen 303,623-token P4 baseline.
- Failing-first evidence: Both flagged-count CLI cases failed on the missing count. The glow unit test failed before the scale existed, and the actual 40-brain Chromium viewport measured 5.177% pure-white pixels, exceeding the 2% threshold. The slash-word test failed because commands and units were redacted. Both new inspection quota tests failed with premature 429 responses. All affected tests passed after their respective fixes (34 ingest/correction tests, the glow test, both path checks, and 16 web map/search tests).
- Verification: Local pnpm lint, pnpm test, offline web build, and pnpm test:storage with ENGRAM_WEB_E2E=1 passed. The final public-demo smoke assertion was also checked with targeted ESLint and formatting. The 40-brain focused browser check at 1366 × 768, DPR 1 improved from 5.177% to 1.169% pure-white pixels; the integrated browser fixture measured 1.255%. The integrated 215-note SwiftShader p95 frame intervals were 583.3/350.0 ms desktop and 100.1/33.4 ms mobile (initial/settled), with final quality tier 0 and DPR 0.75 in both cases. The storage check included 71 dream database tests, flagged-checkpoint/replay assertions and MCP contract checks. The last commit is documentation-only and is covered by hosted CI. No private eval, Neon, real provider or live demo was used.
- Commits / PR: [Flagged chunks](https://github.com/Ath-12/engram/commit/39e1021) · [Dense galaxy](https://github.com/Ath-12/engram/commit/8648558) · [Slash-word redaction](https://github.com/Ath-12/engram/commit/bd51adc) · [Inspector quota](https://github.com/Ath-12/engram/commit/5b3caa1) · [PR #47](https://github.com/Ath-12/engram/pull/47).
- My judgement: I approved these small fixes before sharing the demo publicly. Maps with 12 or fewer brains keep their look, and the README now says plainly that file import does not work on macOS.
- Screenshot:

## 2026-12-23 — Mobile demo galaxy framing

- Date: 2026-12-23
- Stage: Build
- Title: Make the mobile demo galaxy visible on arrival and add a social preview
- Model / effort: gpt-6.2-sol / medium
- Why: The six sample questions filled the search panel on small screens, obscuring the demo's brain map. Shared links also needed a social preview.
- Codex features used: Repository engram-ui skill, failing-first Chromium checks, disposable synthetic PostgreSQL, offline E: model cache, screenshot capture, Git and GitHub.
- What was asked: At widths up to 700px, collapse the sample queries by default, keep search and token proof readable and scrollable, compact the header and Galaxy status with 44px touch targets, reframe the six brains when samples open or close unless the visitor moved the camera, and keep Clear search reachable. Add Open Graph and Twitter metadata using the existing preview asset and preserve the desktop layout.
- What was produced: An accessible sample toggle with aria-expanded and aria-controls, compact mobile panels, panel-aware overview framing, persistent manual-camera handling until reset, and mobile label placement that avoids brain cores. The existing 1280×640 preview is served at /social-preview.png with metadataBase set to https://engram.builtbyatharva.com.
- Failing-first evidence: At 390×740 and 360×640 only one of the six projected cores was in the unobstructed canvas and the sample toggle was absent. The final checks passed at both sizes with six unobstructed cores, no horizontal scroll, 44px touch targets, open/close reframing, preserved manual zoom, selected sample results, token proof and reachable Clear search.
- Verification: pnpm lint, all 20 web unit tests, the complete synthetic public-demo browser smoke (including desktop and served metadata/image checks), the Git-ignore check and staged diff check passed. The fixture had 6 brains, 121 searchable notes and 12 synthetic sources. Both screenshots used the 390×740 CSS viewport and WebGL drawing buffer, DPR 1, with reduced motion. The fixture was reseeded between captures, so the coordinates and colors may differ. No private evaluation, Neon or live provider was used. eval/RESULTS.md SHA-256 remained BBD232DDA6EA7EB8AE69E48171ED3DA34C9B9449909B509DD82FB8772F3C7B0E; untracked test screenshots were excluded.
- Commits / PR: [Implementation commit](https://github.com/Ath-12/engram/commit/97e2cb8984f7c6a13554257fa2842aef89e59646) · [Draft PR #48](https://github.com/Ath-12/engram/pull/48).
- My judgement: I opened the live demo on my phone after sharing it and saw that the sample questions covered the brain map. I asked for the samples to start collapsed so visitors see the galaxy first.
- Screenshot: [Before, 390×740](screenshots/2026-12-23_build_mobile-demo-before-390x740.png) · [After, 390×740](screenshots/2026-12-23_build_mobile-demo-after-390x740.png).

## 2026-12-24 — Agent-authored file imports

- Date: 2026-12-24
- Stage: Build
- Title: Let a connected agent distil source files
- Model / effort: gpt-6.2-sol / high
- Why: Let the connected agent handle distillation so a provider quota does not pace a file import.
- Codex features used: Plan Mode, focused failing-first checks, synthetic stdio clients, disposable PostgreSQL, and Git and GitHub.
- What was asked: Add MCP tools to prepare file chunks and submit agent-written notes, reuse existing ingest safeguards, cap submissions, and add an Engram memory skill. Test with synthetic data and publish a draft PR.
- What was produced: `prepare_source` batches chunks and shares the distillation rules. `submit_notes` checks quotes against the original chunk, embeds accepted notes locally, and checkpoints under the same claim used by the CLI. Publication requires all chunks, including those with an empty note list. Engram records `connected-agent` with model `unknown`. The skill covers retrieval, citation, file digestion, and saving decisions on request.
- Failing-first evidence: In the focused stdio fixture, the wrong quote returned a success response, the first resume checkpoint count stayed at zero, the CLI race test observed a response before an agent claim, the publication test found no checkpointed note, and an empty submission failed to complete its chunk. All five passed after implementation.
- Verification: `pnpm lint`, `pnpm test`, and `pnpm test:storage` passed. The storage fixture confirmed both directions of CLI contention, publication recovery after the last checkpoint, citation offsets, redacted errors, and seven-tool discovery with a fixture that fails if the agent tools create a provider. Its synthetic search evaluation returned 100% cited-phrase recall@5 for two covered answerable queries and passed the empty case. The protected evaluation file’s SHA-256 matched the baseline and the three private screenshots stayed untracked.
- Windows cache-path follow-up: `MODEL_CACHE_DIR` now accepts both `E:/model-cache` and `E:\model-cache`. The forward-slash cases failed before the fix and passed afterward. The test uses Windows path semantics on every host and checks that other drives and paths without an explicit E: root are rejected.
- Commits / PR: [PR #49](https://github.com/Ath-12/engram/pull/49)
- My judgement: Groq's free daily limit made importing my files take days, so I asked for a way to let my connected AI write the notes itself. I approved this plan because Engram still checks every quote and stays in control of what gets saved. I then tested it on one of my own files. Codex finished the 17 remaining chunks and added 43 notes, and a search returned one of them with its source.
- Screenshot: [Agent-authored file import and cited search](screenshots/2026-12-24_test_agent-file-import.png)

## 2026-12-24 — Rank automatic search across all brains

- Date: 2026-12-24
- Stage: Build
- Title: Rank automatic search across all brains
- Model / effort: gpt-6.2-sol / high
- Why: A brain with the best average similarity can hide the best individual note.
- Codex features used: Plan Mode, targeted regression tests, pgvector fixtures, Playwright, Git and GitHub.
- What was asked: Search the whole library by default. Preserve explicit brain selection and give each hit its own scope, citations and token comparisons.
- What was produced: Core now ranks a single pool. MCP and the dashboard show each hit’s brain, the map highlights published hits across brains, and token proof counts shared sources once. The six demo presets reuse the stored vectors. No migration or added dependency.
- Failing-first evidence: Before the fix a searchable note in a zero-centroid brain returned zero hits. On the 2,000-note benchmark, the previous implementation missed the expected winner at k=5.
- Verification: Lint passed. The workspace unit command stopped in core. Its serial retry passed 220 tests and timed out on the source retirement CLI case, which passed in isolation. MCP, web, evaluation, dream and demo configuration suites passed separately. Disposable storage reached the dream worker timeout. Two follow-up checks exposed outdated single-brain expectations. After updating those assertions, 71 database tests and the dream CLI and grant checks passed in a temporary runner with a longer timeout. The remaining storage checks, Chromium dashboard, map and public demo passed separately.
- Synthetic comparison: 3dad6c36c and 7f88f1a22. On 2,000 synthetic notes in 20 brains, the answer in the second brain moved from a miss to rank 1. With k=5, 3 warm-ups and 21 measured read-only searches per revision, the reranker received 100 candidates before and 291 after. The paired run on the same disposable pgvector database measured 362.3 ms median and 473.7 ms p95 before, then 314.8 ms median and 431.0 ms p95 after. Earlier separate runs measured 443.7 ms and 502.0 ms median respectively. Host load varied enough to reverse the timing difference.
- Preset verification: The updated search served all six preset queries on the existing 121-note synthetic database without reseeding. The pottery preset returned 695 tokens. The whole library had 5,765 tokens (5,070 saved, 87.9%). Contributing brains had 1,006 tokens (311 saved, 30.9%). Only Ceramic Glazes supplied ranked hits.
- Commit / PR: [Implementation](https://github.com/Ath-12/engram/commit/7f88f1a22a8d98c1d131e6bd126cd05e31fd3e05)
- Real library (Test): With 14/16 frozen files, the right source reached the top 5 on 10/22 covered questions (45.45%) at `3dad6c3` and 14/22 (63.64%) at `f4030c7`. Across all answerable questions that was 10/27 (37.04%) and 14/27 (51.85%). Exact cited phrase recall stayed at 0.00% and empty-query passes stayed at 0/3. Two files changed after the freeze and were excluded. See [results](../eval/RESULTS.md) and [PR #50](https://github.com/Ath-12/engram/pull/50).
- My judgement: I saw my real score drop after the first dream, so I approved searching every brain instead of guessing one. I then measured my own library before and after. The right file reached the top 5 for 14 of 22 covered questions, up from 10. Exact sentence matching is still 0%, and questions with no answer still return notes, so there is more to fix.
- Screenshot: [Before dream (12/16 files)](screenshots/2026-12-23_test_real-library-eval-before-dream.png), [Dream cycle](screenshots/2026-12-23_test_real-library-dream.png), [After dream (12/16 files)](screenshots/2026-12-23_test_real-library-eval-after-dream.png), [Library-wide evaluation (14/16 files)](screenshots/2026-12-24_test_library-wide-search-eval.png)

## 2026-12-24 — Prepare Engram Galaxy 0.1.0

- Stage: Build
- Model / effort: gpt-6.2-sol / high for the build and medium for the fixes
- Why: Install all seven MCP tools without cloning the repository.
- Codex features used: Plan Mode, official documentation, terminal, disposable Docker fixture, npm pack, Git and GitHub.
- What was asked: Prepare npm and Registry metadata, recoverable setup and release documentation.
- What was produced: Compiled CLI with password rotation, verified remote TLS, private config, portable local model paths and a Linux CI package check. Publication stays with the owner.
- Verification: Windows lint passed. The full unit command stopped on a stale invalid path. It created an empty C:\model-cache directory, verified empty and removed. The corrected file passed 16 cases. The other suites passed separately. The 46,470-byte tarball installed outside the workspace on E:. Disposable PostgreSQL setup, cancellation, failed config save, recovery, seven tools, note creation and retrieval after restart passed. Hosted Linux results are tracked in the PR. The owner installed `engram-galaxy-0.1.0.tgz` on Windows, ran setup on a new Neon project, saw all seven tools in Codex, and saved and found a note. SHA-256 `3a1d139ddbe95e5198884d1f9e504bfdebe8be5a01a8747276011533971bb875`.
- Commits / PR: [PR #51](https://github.com/Ath-12/engram/pull/51)
- My judgement: Before publishing, I asked for clearer setup errors and a pgvector version check. Then I installed the exact release file on my Windows PC, set it up on a new Neon project and connected it to Codex. All seven tools appeared, and the note I saved came back as the top result with its source.
- Screenshot: ![Windows setup](screenshots/2026-12-24_test_galaxy-setup-complete.png) ![Codex clean install](screenshots/2026-12-24_test_galaxy-clean-install.png)

## 2026-12-24 — Publish Engram Galaxy 0.1.0

- Stage: Ship
- Model / effort: gpt-6.2-sol / light for evidence recording
- Why: Make Engram Galaxy installable through npm and discoverable in the official MCP Registry.
- Codex features used: Screenshot inspection, terminal, Git and GitHub.
- What was asked: Record Atharva's publication, update installation and release documentation, and correct earlier evidence.
- What was produced: Atharva published [engram-galaxy@0.1.0](https://www.npmjs.com/package/engram-galaxy) to npm and [io.github.Ath-12/engram-galaxy](https://registry.modelcontextprotocol.io/v0.1/servers?search=engram-galaxy) to the MCP Registry on 2026-12-24. The npm file has the same SHA-256 as the file tested in [PR #51](https://github.com/Ath-12/engram/pull/51).
- Commits / PR: [Publication documentation](https://github.com/Ath-12/engram/pull/52)
- My judgement: I published only after testing the exact file on my own PC. My first tries failed because npm on my PC pointed to a different registry and my account had no two-factor authentication. I fixed both, published to npm, then listed it in the official MCP Registry.
- Screenshot: [npm](screenshots/2026-12-24_ship_npm-engram-galaxy.png), [MCP Registry](screenshots/2026-12-24_ship_mcp-registry.png)

## 2026-12-24 — Repair evidence links and judgement headings

- Stage: Document
- Model / effort: gpt-6.2-sol / light
- Why: Keep evidence accessible after branch deletion.
- Codex features used: Git, GitHub and PowerShell.
- What was asked: Clean up the template, evidence and merged PR descriptions.
- What was produced: A shorter judgement heading and a permanent publication link.
- Commits / PR: [PR #53](https://github.com/Ath-12/engram/pull/53)
- My judgement: I noticed that old pull requests still said 'leave empty' next to judgements that were filled in. I had the template fixed, along with evidence links that broke when branches were deleted.
- Screenshot:

## 2026-12-25 — Split large brains

- Stage: Build
- Model / effort: gpt-6.2-sol / medium (implementation), low (follow-up evidence)
- Why: One brain held 3,397 of 3,521 notes in the reported run.
- Codex features used: PowerShell, pytest and Git.
- What was asked: Split clusters above 100 while preserving ID matching and noise.
- What was produced: Seeded KMeans targeting 40 notes per group. The synthetic regression returned two groups before and six after. All 82 worker unit tests passed. On my real library, run d38c9ac9 published all 3,521 notes, and brains holding notes went from 3 to 87, the largest with 98.
- Commits / PR: [1aa49ee](https://github.com/Ath-12/engram/commit/1aa49ee), [PR #54](https://github.com/Ath-12/engram/pull/54)
- My judgement: My dream run put 3,397 of 3,521 notes into one brain, and I chose to fix it before submitting. I ran the fix on my own library from this branch and got 87 brains with notes instead of 3. Many still have temporary names.
- Screenshot: [Dream run](screenshots/2026-12-25_test_split-large-brains.png)

## 2026-12-27 — A · Measure search quality

- Date: 2026-12-27
- Stage: Test
- Title: Measure search quality
- Model / effort: gpt-6.3-astra / high
- Why: Related questions can retrieve plausible notes even when no source answers them.
- Codex features used: Goal, isolated Git worktree, PowerShell and GitHub.
- What was asked: Freeze a synthetic benchmark before comparing simple ranking and abstention policies.
- What was produced: 285 notes and 75 questions with local MiniLM. Tuning found 40/40 sources, 0/10 correct empty results and 0/40 false rejections. No alternative improved empties without sacrificing sources. Production search stayed unchanged. One holdout run found 18/20, 0/5 correct empties and 0/20 false rejections, averaging 3.74 ms including embedding and in-memory ranking, excluding SQL. Lint and full tests passed.
- Commits / PR: [Baseline 0de8916](https://github.com/Ath-12/engram/commit/0de89169d86b30321df8bc0ccaaa6d178294441b) · [PR #55](https://github.com/Ath-12/engram/pull/55) · [e75a5b9](https://github.com/Ath-12/engram/commit/e75a5b98e9ac5f867570f58226173956bb39cda8) · [CI](https://github.com/Ath-12/engram/actions/runs/52083936147)
- My judgement: The tests found nothing better than the current search, so I kept it unchanged. Questions with no answer are still a weak point.
- Screenshot: [Synthetic benchmark report](screenshots/2026-12-28_pr-55.png)

## 2026-12-27 — B · Improve distillation and preserve citations

- Date: 2026-12-27
- Stage: Build
- Title: Improve distillation and preserve citations
- Model / effort: gpt-6.3-astra / high
- Why: A chunk can omit its subject or repeat the same evidence across a forced split.
- Codex features used: Goal, isolated Git worktree, PowerShell and GitHub.
- What was asked: Give providers and connected agents safe context, suppress clutter and check boundaries, duplicates and counts.
- What was produced: Prompt v2 uses a bounded display title and optional heading as untrusted context. Neutral mode suppresses both identifying fields. Five clutter examples and one repeat were removed while three qualified claims survived. An overlapping transcript produced four notes before, one after, with both references. Markdown and transcript byte boundaries, overlaps and source token counts passed without chunker changes. Lint, full tests, fake providers and disposable storage passed.
- Commits / PR: [PR #56](https://github.com/Ath-12/engram/pull/56) · [0500230](https://github.com/Ath-12/engram/commit/05002306a0d0da75245632f722cd8e179e96f984) · [CI](https://github.com/Ath-12/engram/actions/runs/52085124532)
- My judgement: I imported a new file of my own with this code. It finished with 110 notes from 21 chunks. I have not checked every note.
- Screenshot: [Clutter and numeric conditions test](screenshots/2026-12-28_pr-56.png)

## 2026-12-27 — C · Protect dream naming and filter lists

- Date: 2026-12-27
- Stage: Build
- Title: Protect dream naming and filter lists
- Model / effort: gpt-6.3-astra / high (initial change), gpt-6.2-sol / high (dynamic reserve)
- Why: Retries can use the entire budget before labels run. A failed refresh can replace a useful name.
- Codex features used: Goal, isolated Git worktree, PowerShell and GitHub.
- What was asked: Reserve label attempts, keep safe names, measure grouping and hide empty automatic brains.
- What was produced: Up to 96 of 120 attempts go to pairs when at least ten original notes are eligible for grouping. The retry fixture named 2/2 groups on the first run, previously 1/2. Deferred pairs rose from 2 to 10 and completed on the next run. Safe names survive without caching failed refreshes. Empty automatic brains remain addressable by ID. The largest groups at 20, 200 and 3,500 notes were 10, 20 and 50. The follow-up estimates the number of new or temporary names, reserves 24–90 attempts when grouping is possible and names those groups first. The regression covered 65 temporary names among 87 groups. No clustering change. Lint, full tests and disposable storage passed.
- Commits / PR: [37509f5](https://github.com/Ath-12/engram/commit/37509f50a400895daee66552925898ba441e2267) · [CI](https://github.com/Ath-12/engram/actions/runs/52085881158) · [PR #57](https://github.com/Ath-12/engram/pull/57) · [dc89ac2](https://github.com/Ath-12/engram/commit/dc89ac219f7ed234d92c8a90d4be17b4a34c049e) · [CI](https://github.com/Ath-12/engram/actions/runs/52092536176)
- My judgement: I ran dream on my real library and it published all 3,631 notes. It used all 120 AI attempts and many brains still had temporary names, so I asked for readable names in #58.
- Screenshot: [Temporary names first test](screenshots/2026-12-28_pr-57.png)

## 2026-12-27 — D · Consolidate quality evidence and handover

- Date: 2026-12-27
- Stage: Document
- Title: Consolidate quality evidence and handover
- Model / effort: gpt-6.3-astra / high
- Why: Each independently reviewed branch needs an accurate record without competing edits to shared logs.
- Codex features used: Goal, isolated Git worktree, PowerShell and GitHub.
- What was asked: Keep evidence and handover changes on a final docs-only branch.
- What was produced: Recorded the three draft heads and CI runs, synthetic results, limitations, decisions and maintainer checks. Checked the file allowlist, links, blank judgement fields and whitespace.
- Commits / PR: [Docs checkpoint 51ed305](https://github.com/Ath-12/engram/commit/51ed30561b5ba84592cf4ec2e3ceae26bce9b630) (docs only, no PR requested)
- My judgement: I tested the combined code on my own library before I approved any merge.
- Screenshot:

## 2026-12-27 — Galaxy v2 and the public demo tour

- Date: 2026-12-27
- Stage: Build
- Title: Galaxy v2, parts 1–5
- Model / effort: gpt-6.3-astra / high
- Why: A focused label could move before mouse release. People also needed a way to trace answers back to files.
- Codex features used: Scheduled work, local Git, Playwright, screenshot review, disposable PostgreSQL and GitHub.
- What was asked: Stabilise clicks, organise the map around search and files, clarify dense libraries and introduce the public demo.
- What was produced: Real 100 ms mouse checks at all three levels, a responsive map and inspector, file navigation, related brains, an optional intro, a cited tour and How it works. Two visual revisions addressed search wrapping, mobile navigation, spacing and zoom labels. Synthetic captures in evidence/screenshots/2026-12-27_galaxy-v2-* use isolated examples. At 1440×900, 1024×768 and 390×844 the overview buffers measured 878×701, 560×569 and 390×579. All 90 brain centres in the 3,600-note fixture cleared the panels. Production browser checks used a separate disposable fixture.
- Commits / PR: [Tour checkpoint](https://github.com/Ath-12/engram/commit/fd915d3e8e7571c3abe01d0b148529e35769d720) · [PR #58](https://github.com/Ath-12/engram/pull/58) · [a496327](https://github.com/Ath-12/engram/commit/a496327f848389b35b99d17e65a9ef41f373bafc) · [CI](https://github.com/Ath-12/engram/actions/runs/52163487263)
- My judgement: On my real library, the first version had jumping labels, no motion I could see and a harsh white Inbox, so I sent it back. In the new version, brains opened with one click, clicking after clearing a search worked, and the names made sense to me.
- Screenshot: [Original synthetic tour](screenshots/2026-12-27_galaxy-v2-after-tour-1024.png)

## 2026-12-27 — Six new demo topics

- Date: 2026-12-27
- Stage: Build
- Title: Recognisable fictional examples for Galaxy v2
- Model / effort: gpt-6.3-astra / high
- Why: Visitors need familiar questions with answers they can trace to a file.
- Codex features used: Git, scheduled work, disposable PostgreSQL, local MiniLM and Playwright.
- What was asked: Add six fictional topics on a separate branch, verify fresh and incremental seeding and document the manual update.
- What was produced: Twelve new files and six additional questions. The deterministic fixture now accepts the context added by #56. A fresh seed and a six-topic upgrade each returned 12 brains, 193 notes and 24 sources. Repeating both seeds preserved source IDs. Chromium checked all six new questions and the cited tour at 1440, 1024 and 390 pixels. Manual release steps are in apps/web/README.md. No live update was run.
- Commits / PR: [PR #59](https://github.com/Ath-12/engram/pull/59) · [301ae5e](https://github.com/Ath-12/engram/commit/301ae5ef903f8abad43b3eed52fb20b4485c45a7) · [CI](https://github.com/Ath-12/engram/actions/runs/52128976518)
- My judgement: A friend saw the old demo and asked what Engram does. I asked for familiar topics and a short introduction.
- Screenshot: [Synthetic support question](screenshots/2026-12-27_demo-support-1440.png)

## 2026-12-28 — Galaxy interaction, naming, motion and depth

- Date: 2026-12-28
- Stage: Build
- Title: A navigable three-dimensional map for large libraries
- Model / effort: gpt-6.3-astra / high
- Why: The old search projection could still receive clicks and placeholder names obscured the library.
- Codex features used: Scheduled continuation, GitHub Actions logs, Playwright mouse events, GPU measurement, screenshot comparison and disposable PostgreSQL.
- What was asked: Stabilise clicks at 88 brains, restore motion control, name unlabeled groups, move Inbox to an outer ring and make search visible in depth.
- What was produced: Real 100 ms press checks, a 90-second rotation, a reduced-motion override, distinctive words with uncached draft status, a web-only Inbox alias, nested shells, curved links and an amber search pulse. Four capture rounds refined the too-faint shell, hard-to-follow labels and truncated mobile names. See evidence/screenshots/2026-12-28_galaxy-shells-* for 6, 12 and 88 groups at 1440×900 and 390×844. Static buffers were 878×679 and 390×605. The 88-group synthetic view showed 59 and 18 labels, increasing to 75 and 23 after zoom. No measured overlaps or hidden centres. In a separate moving 1440×900 Chromium run on a GTX 1650 with 3,631 synthetic notes, the 878×701 buffer averaged 144 animation callbacks per second over 11 seconds with a 7 ms p95 interval. This measures browser frame cadence.
- Commits / PR: [PR #58](https://github.com/Ath-12/engram/pull/58) · [a496327](https://github.com/Ath-12/engram/commit/a496327f848389b35b99d17e65a9ef41f373bafc) · [CI](https://github.com/Ath-12/engram/actions/runs/52163487263)
- My judgement: On my real library, the first version had jumping labels, no motion I could see and a harsh white Inbox, so I sent it back. In the new version, brains opened with one click, clicking after clearing a search worked, and the names made sense to me.
- Screenshot: [88 synthetic groups](screenshots/2026-12-28_galaxy-shells-88-1440.png)

## 2026-12-28 — Continue a project in a second app

- Date: 2026-12-28
- Stage: Build
- Title: Save handoff and Continue
- Model / effort: gpt-6.3-astra / high
- Why: Switching AI tools can mean copying a summary after context is lost.
- Codex features used: Engram memory skill, MCP SDK clients, local synthetic fixtures, Playwright and GitHub.
- What was asked: Test a deliberate handoff before explaining it to visitors.
- What was produced: The first client saved five fictional Windmill notes and disconnected. A second client retrieved the goal and next step with their original note IDs and citations from disposable PostgreSQL. This test uses deterministic fixture vectors and disables provider creation. It checks persistence and retrieval across clients. After it passed, the README, intro and How it works explained saving before a limit and connecting both apps to one library. Chromium verified the story and tour at 1440, 1024 and 390 pixels.
- Commits / PR: [PR #59](https://github.com/Ath-12/engram/pull/59) · [d74b0de](https://github.com/Ath-12/engram/commit/d74b0dedc5920ebaa6c65e45f0e786fc04eb0f18) · [CI](https://github.com/Ath-12/engram/actions/runs/52164334614)
- My judgement: I tried this on my real library. One app saved 15 notes and a second app told the story back. Its first search missed two notes, so it needed more searches.
- Screenshot: [Handoff guide](screenshots/2026-12-28_handoff-1440.png)

## 2026-12-27 — Failed experiment · Search reranker

- Date: 2026-12-27
- Stage: Test
- Title: Reject the offline cross-encoder
- Model / effort: gpt-6.2-sol / high
- Why: A related note can score highly even when it omits the answer.
- Codex features used: Separate Git worktree, frozen synthetic fixture, local CPU inference and tests.
- What was asked: Test whether scoring the top 30 candidates again helps with missing answers while preserving source hits.
- What was produced: 585 synthetic notes and 100 questions. Tuning hits rose from 22/30 to 27/30. With the cutoff frozen, the one held-out comparison fell from 27/30 to 23/30 sources in five. Wrongly empty answers rose from 1/30 to 4/30. Correctly empty results stayed at 0/20. Mean time rose from 3.24 to 38.21 ms (+34.97 ms, excluding PostgreSQL). Only the speed gate passed. Production search stayed unchanged.
- Commits / PR: [codex/search-reranker](https://github.com/Ath-12/engram/tree/codex/search-reranker) · [Frozen baseline](https://github.com/Ath-12/engram/commit/cd4dd3bc70edd4f7b4411ede7b59fbb1664f889a) · [Results at a50273a](https://github.com/Ath-12/engram/blob/a50273ad33eb4ed9e6367cf484a64e0b41bdec47/eval/RERANKER.md)
- My judgement: It was slower and found fewer right sources, so I kept it out of Engram.
- Screenshot:

## 2026-12-28 — Contest submission preparation

- Date: 2026-12-28
- Stage: Document
- Title: Recording controls, search, 3D recovery and contest walkthrough
- Model / effort: gpt-6.3-astra / high
- Why: Record the moving galaxy without exposing library names, make large collections easier to browse and keep notes accessible without 3D.
- Codex features used: PowerShell, TypeScript, Playwright, local MiniLM, GitHub Actions logs and Git.
- What was asked: Finish the contest branch with synthetic data, replace the old README visuals and reconcile the evidence and judgements.
- What was produced: Names and Library preferences, Full view, a size-sorted browser and an explicit fresh-canvas retry. Chromium exercised mouse, keyboard and touch with 12 and 88 synthetic groups at 1440×900 and 390×844. Initial buffers were 878×696 and 390×577. All 30 navigation cycles released their contexts. The tests caught a visible mobile inspector, an Escape key that only woke sleeping controls and the Library reopening on context loss. Full view now hides both panels through failed and successful retries. Lint and 32 web tests passed. [Initial CI](https://github.com/Ath-12/engram/actions/runs/52207280952) exposed a browser selector matching both search fields. The check now targets the labelled memory query. The [17.5-second GIF](../docs/assets/demo.gif) uses 24 fictional files, 193 notes, synthetic positions and local in-memory ranking. The recording shows the local UI. No real-library evaluation was run.
- Commits / PR: [PR #59](https://github.com/Ath-12/engram/pull/59) · [890474b](https://github.com/Ath-12/engram/commit/890474b1df874b4f2c2cf62ae75a78abf456c80f) · [a11de39](https://github.com/Ath-12/engram/commit/a11de399746e2d9f031aeb5d289ff4bafa1b512f) · [0a70f22](https://github.com/Ath-12/engram/commit/0a70f22cc223a222113fd45de4547c5edff68143) · [be58150](https://github.com/Ath-12/engram/commit/be58150f5a2ad4d87a88e68e669a8eb452e455ea) · [CI](https://github.com/Ath-12/engram/actions/runs/52208212432) · [7bb84a5](https://github.com/Ath-12/engram/commit/7bb84a5852cb64a6419041e810beab1183f9ee49) · [Latest checks](https://github.com/Ath-12/engram/pull/59/checks)
- My judgement: I asked for Hide names and Full view so I can show my library without showing private names.
- Screenshot: [12-topic galaxy at 1920×1080](screenshots/2026-12-28_galaxy-1920x1080.png)

## 2026-12-28 — README redesign

- Stage: Document
- Title: Restore the product header and show the handoff between apps
- Model / effort: gpt-6.2-sol / medium
- Why: Help a new reader understand what Engram does and choose between npm 0.1.0 and the full repository.
- Codex features used: Git, GitHub connector, PowerShell and Playwright.
- What was asked: Redesign the logo, restore linked badges and make the demo and quick install easy to find.
- What was produced: A constellation logo, linked badges, a handoff comparison, a source-to-brain diagram and expandable setup and reference sections. Checked GitHub in light and dark modes at 1440 and 390 pixels. The npm page returned a 403 challenge. The npm registry confirmed engram-galaxy 0.1.0. The MCP Registry returned io.github.Ath-12/engram-galaxy.
- Commits / PR: [cb4b77c](https://github.com/Ath-12/engram/commit/cb4b77c) · [PR #59](https://github.com/Ath-12/engram/pull/59)
- My judgement: I checked the README and it looked bland, with no logo or badges, so I asked for a redesign.
- Screenshot: [GitHub README in dark mode at desktop width](screenshots/2026-12-28_readme-github.png)

## Contest submission point
The Git tag `contest-submission` marks the version I submitted on 28 December 2026. Codex was used to build everything up to that tag. From 30 December, I continue Engram on a separate branch with other AI agents as well. Please review the project at that tag.

## 2026-12-28 — Grouping preview

- Stage: Test
- Title: Reproduce unstable Inbox counts and preview deterministic grouping
- Model / effort: gpt-6.3-astra / high
- Why: Test whether more notes can be grouped without losing unrelated notes or destabilizing brain IDs.
- Codex features used: Separate Git worktree, PowerShell, local MiniLM, Python worker, disposable Docker Postgres, GitHub and Actions.
- What was asked: Protect the submission, reproduce both extremes, compare deterministic options, check one holdout, retain the submitted method on any miss and provide a private read-only preview.
- What was produced: [Experiment and preview instructions](../workers/dream/README.md#synthetic-grouping-check). Adding 100 mixed synthetic notes changed Inbox from 653 to 2,867. On the separate 4,000-note holdout, Inbox fell from 504 to 204 and correct placements rose from 3,446 to 3,748. The candidate left 159 of 200 unrelated notes in Inbox, one short of the minimum. Production stays unchanged. Lint, 423 unit tests, the cached embedding test and disposable storage checks passed. No private evaluation or hosted data access.
- Commits / PR: [6935ac1](https://github.com/Ath-12/engram/commit/6935ac12ffc743766b3418e3aabad086c4511fa4) · [Draft #60 into next](https://github.com/Ath-12/engram/pull/60) · [Checks](https://github.com/Ath-12/engram/pull/60/checks)
- My judgement: I ran the preview on my real library. Unsorted notes fell from 2,832 to 2,028, which is not enough, so I asked for a version that also uses the source file.
- Screenshot:

## 2026-12-28 — Source-aware grouping

- Stage: Build and Test
- Title: Recover unsorted notes using shared sources and semantic similarity
- Model / effort: gpt-6.3-astra / high
- Why: The owner's earlier preview left more than half the library unsorted, concentrated in long, varied sources.
- Codex features used: Git worktree, PowerShell, TypeScript MiniLM on CPU, Python tests, disposable Docker Postgres and GitHub Actions.
- What was asked: Build harder independent fixtures, freeze the chosen method before holdout, add a terminal-only sample and change normal dream only if all gates pass.
- What was produced: [Experiment](../workers/dream/README.md#source-grouping-evaluation). On tuning, Inbox fell from 1,658 to 459. The new holdout passed with 420 of 3,645 in Inbox, 97.27% correct placement, 185 of 200 unrelated notes and 109 of 130 long-file strays left in Inbox. Maximum size was 100. ID retention reached 95.64% and 96.05% in the two growth cases. Same inputs gave identical assignments in under two seconds. With previous results as history, 237 tuning assignments changed. Two complete synthetic publications kept all 72 notes in the same 12 brains with the same names. Lint, 437 unit tests, local embedding and disposable storage checks passed. No private run.
- Commits / PR: [0158153](https://github.com/Ath-12/engram/commit/0158153a7217dd625c548cdf90ea0480f1eeb1ed) · [2eaf1be](https://github.com/Ath-12/engram/commit/2eaf1be79b520efa27b9958d08c54233790db236) · [Draft #60 into next](https://github.com/Ath-12/engram/pull/60) · [Checks](https://github.com/Ath-12/engram/pull/60/checks)
- My judgement: I ran the preview on my real library. Unsorted notes would fall from 2,832 to 512. I looked at 10 sample brains: most were clearly about one subject and two were looser, so I accepted it.
- Screenshot:

## 2026-12-29 — Contents search

- Date: 2026-12-29
- Stage: Test
- Title: Can a file contents list improve search?
- Model / effort: GPT-6.3 Astra / High
- Why: A file title can identify the right source even when the note omits its subject. Restricting search can also hide the answer.
- Codex features used: Separate Git worktree, two fresh blind subagents, local TypeScript evaluation, GitHub draft PR and Actions.
- What was asked: Freeze two synthetic libraries, compare five methods, lock one candidate and build only if it passes all four marks on one holdout.
- What was produced: [Protocol](../eval/contents/README.md), committed picks, ranks and [results](../eval/contents/RESULTS.md). Mix E found 32/45 against 31 on tuning and 28/45 against 26 on holdout. Two extra hits fell short of four. The other three marks passed. Production stayed unchanged. Lint and 441 local tests passed with the older search fixture test excluded locally.
- Commits / PR: [Freeze](https://github.com/Ath-12/engram/commit/a15c215cf5ff5f7a03f22a00b39eec4dd347b5e2), [tuning picks](https://github.com/Ath-12/engram/commit/a6fc8bad9d5f2fb564cc8b76b4852fb559b1dd9f), [candidate](https://github.com/Ath-12/engram/commit/1f285935ba409b5238b12d0c0b8ff14e279b53cf), [holdout picks](https://github.com/Ath-12/engram/commit/b8c5155fcbc0ee98db5e70a25e814f09e80fd9d5), [result](https://github.com/Ath-12/engram/commit/3ec070b5d6efd82b7057c334225cbf29990c8459), [PR #61](https://github.com/Ath-12/engram/pull/61).
- My judgement: I asked for this test after a teacher suggested filters and a contents list. The mix found 28 of 45 right notes against 26 today, but I needed 30, so I'm keeping the current search. The idea helped only when the question named a file, topic or date.
- Screenshot:

## 2026-12-30 — Missing notes

- Date: 2026-12-30
- Stage: Build and Test
- Title: Stop dropping good notes over small quote differences
- Model / effort: claude-opus-5-6 / high
- Why: On the private library, Atharva found that 6 of 13 test questions had no matching note. A quote that differed by one curly apostrophe, special hyphen or capital letter dropped the whole note without a visible warning.
- Codex features used: None. Built with Claude Code using a separate Git worktree, failing tests first, disposable Docker Postgres and GitHub Actions.
- What was asked: Match quotes on a normalised copy while saving exact source bytes, ask once more for dropped notes, print losses after imports, add a read-only count and propose a safe recovery without building it.
- What was produced: 35 of the first 60 matching tests failed before the fix. Non-breaking spaces already matched. The tests also showed that the old matcher accepted quotes cut from inside a word or number, which now fail. The quote retry shares the existing three attempts and never loses accepted notes. Atharva approved migration `0019` with limits: counts only, `engram_app` only and direct reads of `chunk_reviews` still refused. Disposable Postgres checks cover imports without `0019`, the counts, every other role and the documented re-import. The MCP result stayed unchanged because its schema is closed. A review then found that quotes next to glued transcript timestamps were rejected. All four examples failed as tests before the fix. Complete timestamps and matching spoken labels are now boundaries on both sides, and a number can no longer be cut from its unit. Two synthetic comparisons with the matcher on `next` list the remaining stricter cases. No private data, Neon or provider calls.
- Commits / PR: [cd232d0](https://github.com/Ath-12/engram/commit/cd232d0) · [c01a1cb](https://github.com/Ath-12/engram/commit/c01a1cb) · [d80ccc1](https://github.com/Ath-12/engram/commit/d80ccc1) · [347211d](https://github.com/Ath-12/engram/commit/347211d) · [draft PR #62](https://github.com/Ath-12/engram/pull/62)
- My judgement: I approved a count-only view so the app still can't read the dropped notes themselves. A review caught that the first version rejected quotes next to transcript timestamps, so I had that fixed before merging. I haven't tested it on my real library yet.
- Screenshot:

## 2026-12-30 — Repair lost notes

- Date: 2026-12-30
- Stage: Build and Test
- Title: Add back notes that older imports dropped
- Model / effort: claude-opus-5-6 / high
- Why: Atharva's own real-library results: `pnpm notes:lost` counted 819 notes dropped as `quote_not_found` in 329 chunks, plus 6 chunks without a usable answer, and none could be repaired from saved data. One file imported again with the new matcher went from 82 notes to 99. That run kept 71 notes and dropped 4 in its last part, after an earlier interruption. Importing whole files again spends the free Groq limit, rewrites good notes and changes the file hash used by the frozen eval. The agent did not see or verify these private results.
- Codex features used: None. Built with Claude Code using a separate Git worktree, failing tests first and disposable Docker Postgres.
- What was asked: Build a repair that checks by default, asks only for missing claims, adds without changing existing notes, survives limits, crashes and parallel runs, and keeps review details private.
- What was produced: `pnpm notes:repair`, additive migration `0020`, repair progress in `pnpm notes:lost` and named provider limits in import and correction errors. Repair reuses the import checks and the dream's 0.90 merge limit, with a guard for different numbers and negations. Disposable Postgres checks compare every affected table before and after. They cover exact byte ranges, repeats, an empty answer, a limit and continuing, a failed save, two runs at once, a correction and a retirement during repair, missing files, every role and a library without `0020`. Breaking the retirement, claim and limit rules on purpose made the checks fail. Synthetic data only. No private data, Neon or provider calls.
- Commits / PR: [f9e0e73](https://github.com/Ath-12/engram/commit/f9e0e73) · [260ff23](https://github.com/Ath-12/engram/commit/260ff23) · [#63](https://github.com/Ath-12/engram/pull/63)
- My judgement: I asked for a repair that only adds notes, because importing whole files again would replace good notes and use up my Groq limit. One file tested earlier went from 82 to 99 notes, so the lost notes are worth recovering. I haven't run this repair on my real library yet, so I'll start with 5 chunks and read the new notes first.
- Screenshot:

## 2026-12-30 — Choosier repair and clear errors

- Date: 2026-12-30
- Stage: Build and Test
- Title: Ask repair only for useful notes and say what stopped it
- Model / effort: claude-opus-5-6 / high
- Why: Atharva's own result from repairing 5 real chunks: 15 notes were added, all new and close to the source, but only about half were worth keeping. The rest were course adverts, scene-setting or truisms, and a few added details that their quote did not contain. A missing `MODEL_CACHE_DIR` also gave only a vague error. The agent did not see or verify these notes.
- Codex features used: None. Built with Claude Code using a separate Git worktree, an approved plan, failing tests first and disposable Docker Postgres.
- What was asked: Change only the repair prompt, list the waiting files and repair one by ID, name errors safely in three commands and use only the first provider during repair. No migration, pull request, private data or real provider.
- What was produced: Repair prompt `distillation-repair-v2`, a file list and `--source` in `pnpm notes:repair`, an embedding check before any provider call and four safe error categories. Reading the code showed two gaps, and Atharva approved fixing both. Chunks with no saved notes got the import prompt, and a limit on the quote retry used up a chunk's only try. Atharva also wrote the rule that lets a subject come from elsewhere in the chunk. 41 tests failed before the change. All 457 core tests, 18 MCP tests, lint and the disposable Postgres checks passed. A new check stops a chunk at a limit, runs again and finds each note saved once. Turning that rule off on purpose made it fail. Running the real commands without a model showed that the model library printed raw paths, which is now silenced. The tests prove only that the new rules are sent, not that the notes get better.
- Commits / PR: [ea6ffc6](https://github.com/Ath-12/engram/commit/ea6ffc6) · [Draft #64 into next](https://github.com/Ath-12/engram/pull/64)
- My judgement: I tested the new prompt on 5 real chunks and it added 22 notes. Of the 15 shown, only about 6 were worth keeping and 2 got a cost wrong, so I'm not repairing the other files. I'm keeping this change for the clear errors and safer limits, not because the notes got better.
- Screenshot:

## 2027-01-01 — Open the source behind a note

- Date: 2027-01-01
- Stage: Test and Build
- Title: Test reading the source against notes, a section tree and a context graph
- Model / effort: claude-opus-5-6 / high. Subagents: claude-haiku-5-5 for notes, claude-sonnet-5-6 for everything else
- Why: A friend claimed that PageIndex uses fewer tokens and finds more. Atharva wanted a fair test first, and to build only what wins.
- Codex features used: None. Built with Claude Code using a separate Git worktree, an approved plan, blind subagents, failing tests first and disposable Docker Postgres.
- What was asked: Freeze questions and pass marks, compare seven methods and PageIndex on public and made-up files, run holdout once, build only the winner, and write a private check that Atharva runs. No migration, new dependency, real library or pull request.
- What was produced: [Results](../eval/source-reading/RESULTS.md). Opening the original around two quotes found 31 of 48 holdout answers, against 18 for five notes, with no wrong final answers from either. The context graph gained nothing. The winner became the read-only MCP tool `read_source_passage`. `eval/source-reading/private.ts` repeats the comparison on the real library and prints only counts. PageIndex found 17 of 18 answers on the structured documents against 13 for the winner, but read about 7 times as many tokens.
- Commits / PR: [39abaa5](https://github.com/Ath-12/engram/commit/39abaa5) · [19437f8](https://github.com/Ath-12/engram/commit/19437f8) · [c25cbd4](https://github.com/Ath-12/engram/commit/c25cbd4) · [34d70a9](https://github.com/Ath-12/engram/commit/34d70a9) · [883343a](https://github.com/Ath-12/engram/commit/883343a) · [draft PR #65](https://github.com/Ath-12/engram/pull/65)
- My judgement: I'm adding this because it found 31 of 48 answers against 18 in the test, with no wrong answers, and it only reads my files. PageIndex found more on structured documents but used about 7 times more tokens, so I'm not adding it. My private check shows that five notes still miss the right file for 6 of 19 real questions, and this tool can't fix that. I haven't graded the real answers or tried the tool myself yet.
- Screenshot:

## 2027-01-01 — Compact search replies with ten notes

- Date: 2027-01-01
- What was done: Shortened the `search_memory` reply, compared four ways to choose notes on used public data, made 10 notes the MCP default and simplified the working rules. Built with Claude Code (claude-opus-5-6).
- Result: 10 notes cost 758 tokens on average, against 1,256 for 5 before. They reached the key chunk for 77 of 96 questions, against 69. The other two methods did not earn a holdout. [Results](../eval/compact-search/RESULTS.md)
- Pull request: [draft #66](https://github.com/Ath-12/engram/pull/66)

## 2027-01-01 — One search for a whole task

- Date: 2027-01-01
- What was done: Let `search_memory` search up to four needs in one call, turned its reply into one short text, updated the tool description and skill, and added `pnpm library:counts`. Built with Claude Code (claude-opus-5-6).
- Result: 10 notes cost 433 tokens on average, against 758 before. In twelve made-up tasks, one `needs` call covered 29 of 31 needs and one search covered 22. The test was not blind. [Results](../eval/task-search/RESULTS.md)
- Pull request: [#67](https://github.com/Ath-12/engram/pull/67)

## 2027-01-02 — Test better matching

- Date: 2027-01-02
- What was done: Compared three embedding models, each with and without the file title and section heading, with rules committed first and one holdout run. Wrote a private check for the real library. Built with Claude Code (claude-opus-5-6). A claude-sonnet-5-6 subagent wrote the 48 new questions.
- Result: Today's model with the title and heading reached the key chunk for 45 of 48 questions, against 41 without them. Neither new model did better on tuning. Atharva's private check on 19 real questions went the other way: a right file in the top 5 for 7 against 10 today (2 gained, 5 lost), and in the top 10 for 10 against 12 (1 gained, 3 lost). The rule Atharva set before the check needed at least 3 gained and at most 1 lost in the top 10, so nothing was built and search stays as it is. [Results](../eval/better-matching/RESULTS.md)
- Pull request: [draft #68](https://github.com/Ath-12/engram/pull/68)

## 2027-01-02 — Remove finished worktrees and share caches

- Date: 2027-01-02
- What was done: Removed six finished worktrees and two unused embedding models, after saving the results and notes that a re-run would not reproduce. Then removed the project settings and setup lines that gave each worktree its own pnpm store and caches, and added a rule to remove a worktree after its pull request is merged. Built with Claude Code (claude-sonnet-5-6).
- Result: Free disk space rose from 8.34 GB to 19.86 GB. `git worktree remove` left files behind in all six, so the leftovers were checked against each branch's commit before they were deleted. The main checkout still uses its old store until it is reinstalled.
- Pull request: [#69](https://github.com/Ath-12/engram/pull/69)

## 2027-01-02 — Test searching the original text

- Date: 2027-01-02
- What was done: Compared today's 10 notes with two mixes of notes and original text, with the scorer and pass marks committed first and one check run. Wrote a private check for the real library. Also corrected the pull request of the entry above. Built with Claude Code (claude-opus-5-6).
- Result: Five notes and two passages held the evidence for 38 of 48 questions, against 30 for 10 notes, with 9 gained and 1 lost, at 1.29 times the tokens. All three pass marks were met. On Atharva's 19 real questions it stated the expected fact for 8 against 7 (2 gained, 1 lost), graded with the key already seen. The rule needed at least 4 more, so it is not built. [Results](../eval/original-text/RESULTS.md)
- Pull request: [draft #70](https://github.com/Ath-12/engram/pull/70)

## 2027-01-02 — Teach agents to reword a question

- Date: 2027-01-02
- What was done: Changed the `search_memory` description, the `engram-memory` skill and the MCP README. Agents now pass 2 to 4 wordings of one question, search once more if the notes don't answer, and check that a note is about the same thing. Built with Claude Code (claude-opus-5-6).
- Result: Before the change, a fresh Claude chat that worked this way got 13 of 19 real questions right, 2 partly right and 1 wrong, with 3 "Not found". It was one run, graded by Atharva's coach. The description went from 59 to 77 tokens. No chat has used the new text yet. [Results](../eval/original-text/RESULTS.md#the-same-questions-in-a-chat)
- Pull request: [draft #70](https://github.com/Ath-12/engram/pull/70)

## 2027-01-02 — Main brains

- Date: 2027-01-02
- What was done: Added main brains that Atharva names in a list file, `pnpm brains` to sort notes into them through a file without an AI provider, a small map of the library for connected agents, groups by file or label, and search inside a main brain. Built with Claude Code (claude-opus-5-6).
- Result: Atharva's 25 brains take 552 tokens in the map, with made-up counts. On 2,000 made-up notes, a search inside one main brain took 82 ms, against 55 ms for everything. Lint, all unit tests, the package test, and the storage and dashboard checks on disposable Postgres passed. The optional demo check fails at two steps, and it fails at the same two on `9611a93`. Nothing ran on the real library, so the sorting quality is not known yet.
- Pull request: none yet, branch `claude/main-brains`

## 2027-01-02 — Main brains in the galaxy

- Date: 2027-01-02
- What was done: Showed main brains in the dashboard in three levels: main brain, file or project, notes. Added one Back step per level, a display-only layout, and a browser check on 3,701 made-up notes that also runs in CI. Built with Claude Code (claude-opus-5-6).
- Result: All 24 main brains with notes show their names at 1440 x 900, also while the galaxy turns. At 390 x 844, 16 of 25 names fit, counting Unsorted. On the same made-up notes and a local database, first load took 0.67 s against 9.1 s for the earlier galaxy. A frame took 0.70 ms against 1.12 ms on desktop, and 0.32 ms for both at phone size. Nothing ran on the real library or a real phone.
- Pull request: none yet, branch `claude/galaxy-main-brains`

## 2027-01-02 — Repair the public demo check

- Date: 2027-01-02
- What was done: Made the optional demo check (`ENGRAM_DEMO_E2E=1`) pass again and fixed the zoom label that it caught. Built with Claude Code (claude-opus-5-6).
- Result: The demo's dream checks at most 40 new pairs per run, and 3 were left over. The check now repeats the dream until none waits, at most five times. The zoom never changed: one step is exactly 1.35, and after a resize the computer held 1.3499999999999972, so the label could show 1.3 in place of 1.4. The galaxy now drops that error before it rounds. Nothing else in the demo check failed.
- Pull request: none yet, branch `claude/galaxy-main-brains`
