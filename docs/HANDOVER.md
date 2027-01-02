# Engram handover · 2 January 2027

## Main brains in the galaxy

`claude/galaxy-main-brains` starts at `origin/next` commit `fe9faa3`, the merge of [#71](https://github.com/Ath-12/engram/pull/71). The worktree is `E:\Projects\Engram-galaxy-brains`. The branch is pushed and has no pull request yet. [Evidence](../evidence/EVIDENCE.md#2027-01-02--main-brains-in-the-galaxy). The agent ran nothing on Neon, the private library or an AI provider.

Done:

- **The dashboard shows main brains** in place of the dream's brains, once there are any: main brain, then file or project, then notes. Order, groups and counts match `list_brains` and `get_brain`. [Guide](../apps/web/README.md#main-brains)
- **Back closes one level at a time.** Reloading keeps the level, a link opens its brain, and a search adds no step.
- **Search** names the main brain and the group of each result, on `/` and on `/search`.
- **Without main brains, or without migration `0021`,** the galaxy is the same as before. So is the public demo.
- **A browser check** on 3,701 made-up notes runs with `ENGRAM_WEB_E2E=1`, also in CI.

**The public demo check passes again** (`ENGRAM_DEMO_E2E=1`, still not in CI). Its dream needed a second run to check every pair, and the zoom label flipped between 1.3 and 1.4 because of a rounding error in the galaxy.

The dream, the search ranking, the MCP tools and the stored positions are unchanged.

## Current state

- Nothing was opened with real notes. Names as long as Atharva's were not tried, only made-up ones of similar length.
- The phone pictures come from a phone-sized browser window, not from a real phone.
- The token figure "Contributing brains" still counts the dream's brains, because it is part of the search reply.

## Decisions

- [Decisions of 2 January](DECISIONS.md): main brains replace the dream's brains on screen, positions are for display only, a note that cites several files is one star, and Back steps exist only with main brains.
- The sorting passes if at least 45 of 50 random notes are in the right main brain. Unsorted is right only if the note fits no main brain or is an advert.

## Things to know

- **The stored-positions view is slow in large joins.** Postgres takes `current_note_layout` for a single row. The new query turns nested loops off for its own transaction, which took it from 2.4 s to 0.07 s. The dream's galaxy has the same problem: on the made-up notes, its lines alone took 7.5 s.
- On this PC `pnpm test` can fail when all packages run at once. `pnpm -r --workspace-concurrency=1 test` avoids that. Use PowerShell, because one test of `packages/galaxy` fails in Git Bash.

## Open questions

- Do the real names and sizes look right? Only Atharva can open the real library.
- Does an AI use the map well in a real chat? No chat has used it yet.
- The worksheet from #65 has not been graded. It is in `E:\Projects\Engram\.cache\kept\source-reading-eval`.

## Exact next task

Atharva opens the dashboard on the real library and checks the names, the sizes and Unsorted. If that is fine, open a pull request into `next`.
