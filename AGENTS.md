# AGENTS.md — Engram

## What Engram is
A shared, self-maintaining memory brain for AI agents. Sources (transcripts, docs, notes) are ingested once, distilled into small self-contained memory notes, embedded, clustered into named "brains", and served to agents over MCP. A nightly "dream cycle" merges duplicates, flags contradictions and re-clusters. Every retrieval reports tokens returned vs a full-dump baseline.

## Repo layout (target)
- packages/core   — TypeScript library: ingest, chunk, distil, embed, store, retrieve, token accounting, provider switch
- packages/mcp    — MCP server exposing core as tools (stdio first, HTTP later)
- apps/web        — Next.js dashboard: ingest, brains, proof meter, 3D brain map
- workers/dream   — Python: clustering (HDBSCAN), 3D layout (UMAP), dedupe, contradiction flags, labels
- eval/           — retrieval evaluation set and script
- docs/           — ARCHITECTURE.md, adr/, HANDOVER.md, DECISIONS.md, guides
- evidence/       — EVIDENCE.md log + screenshots for the Codex evidence pack

## Tech rules
- TypeScript strict mode, Node 22, pnpm workspaces. Python 3.13 for workers/dream only, always inside workers/dream/.venv.
- This machine is Windows and the C: drive is nearly full. Never install packages globally or write caches to C:. Model files and caches go under MODEL_CACHE_DIR (on E:).
- Database: Neon Postgres + pgvector, but code must work on any Postgres with pgvector (self-hosters). All schema changes are SQL migration files in db/migrations, never manual. The app connects with a least-privilege role; only migrations use the owner role.
- Only TypeScript code creates embeddings. Python reads stored vectors and never embeds.
- All LLM calls go through one provider interface in packages/core. Providers are tried in the order of LLM_PROVIDERS (OpenAI-compatible endpoints: Groq first, local Ollama as fallback). Never hard-code a provider.
- Never commit secrets. Read keys only from environment variables. Never print keys in logs.
- Never delete memory notes automatically. The dream cycle may merge (keeping provenance) or flag; deletion needs a human.
- The Neon MCP server (when connected) is for development only and limited to the engram project. Use it to inspect; change the schema only through migration files.

## Working rules
- For any task that touches more than 2 files or makes a design choice, propose a plan first and wait for approval.
- Write or update tests with every change. Run tests and the linter before committing. Never commit failing tests.
- Keep changes small: one feature or fix per branch and per pull request. Never push directly to main after the first setup commit.
- When something is ambiguous, ask me instead of guessing.
- Explain in plain language what you changed and why at the end of every task. I am learning, so name any new concept you used in one sentence.

## Sessions and handover
- At the start of a session: read AGENTS.md, docs/HANDOVER.md and the latest entries of docs/DECISIONS.md, summarise where we are, then wait for my task.
- When I say the session is ending, or when this thread is getting long: overwrite docs/HANDOVER.md (done, current state, decisions, open questions, exact next task), append new decisions to docs/DECISIONS.md, complete the evidence entry, and commit on the current branch.

## Commands (update this section as the project grows)
- install: pnpm install
- test: pnpm test
- lint: pnpm lint
- eval: pnpm eval

## Commit format
Conventional commits (feat, fix, test, docs, refactor, chore, ci) with a short body, ending in these trailers:
Stage: <Understand|Plan|Build|Test|Review|Debug|Deploy|Automate>
Model: <model id used for this task>
Effort: <reasoning effort used>

## Pull requests
- Title: conventional-commit style plus the stage, e.g. "feat(core): add chunker [Build]".
- Body: fill every section of .github/pull_request_template.md. Leave "My judgement" empty until Atharva gives his judgement. If he gives it in the thread, copy it word for word into both the PR's "My judgement" section and the evidence entry.

## Evidence log (required)
At the end of every task, append an entry to evidence/EVIDENCE.md using the template there: date, stage, title, model/effort, why, Codex features used, what was asked, what was produced, commits/PR. Leave the "My judgement" and "Screenshot" lines for me; when I dictate my judgement, add it word for word.

## Memory (from week 2)
The Engram MCP server is available as a tool. Before starting a task, search Engram's "engram-dev" brain for related past decisions. After a task, save any new decision as a memory note.
