# Codex evidence

Use this log to record how Codex was used at each stage of the Engram build challenge. Atharva supplies the judgement and screenshots.

## Entry template

- Date:
- Stage:
- Title:
- Model / effort:
- Why:
- Codex features used:
- What was asked:
- What was produced:
- Commits / PR:
- My judgement:
- Screenshot:

## 2026-12-04 — Repository setup

- Date: 2026-12-04
- Stage: Plan
- Title: Set up the Engram repository
- Model / effort: gpt-6.2-sol / medium
- Why: The scaffold was specified in detail. Medium effort suited checking the exact instructions, Git state, and ignore rules.
- Codex features used: Workspace file editing, PowerShell and Git commands, and the GitHub connector for repository metadata.
- What was asked: Initialize the public repository, create the requested project and evidence files, and publish the first setup commit on main.
- What was produced: The repository scaffold, contribution templates, and a handover pointing to P1. Checked Git ignore behavior and staged whitespace. The pnpm test and lint commands had no project scripts to run.
- Commits / PR: `chore: initialize Engram repository` on `main` (first setup commit).
- My judgement: Checked the file tree on GitHub; every item from the prompt is there and the commit has its trailers. Changed nothing.
- Screenshot: [Repository setup screenshot](screenshots/2026-12-04_plan_repo-setup.png)

## 2026-12-04 — Engram problem and user stories

- Date: 2026-12-04
- Stage: Understand
- Title: Define Engram's problem, user stories, and glossary
- Model / effort: GPT-6 / reasoning effort unavailable
- Why: The first user's workflow gives Engram concrete requirements for choosing relevant context, sharing it across agents, and explaining where transcript data goes.
- Codex features used: Workspace editing, primary-source web research, PowerShell document checks, Git commands, and the GitHub connector for branch and PR metadata.
- What was asked: Describe the first user's problem and Engram's overlap with existing tools, write testable user stories and a glossary, document hosted and local-only configurations, and update the PR judgement rule.
- What was produced: Three documents with ten user stories, 31 acceptance criteria, and 70 glossary definitions. The documents explain hosted data flow and mark local-only as a configuration to test later. AGENTS.md now requires copying Atharva's thread judgement word for word into the PR and evidence. Checked the story format, glossary sentences, and local links. No test/lint configured yet.
- Commits / PR: `docs: define Engram's problem and user stories` on `codex/engram-understand`.
- My judgement:
- Screenshot:
