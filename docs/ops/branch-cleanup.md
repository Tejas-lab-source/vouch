# Branch cleanup (Phase 27, 2026-12-17)

Claude does not delete branches. The owner deletes them on GitHub (branch list → bin icon) or with
`git push origin --delete <branch>`. Checked against `origin/main` at `cc051a6`.

"Ahead" = commits on the branch that are not on main. "No diff" = `git diff main...branch` is
empty, so everything on the branch is already in main.

## Safe to delete

| Branch                                         | Ahead | Last commit | Why it is safe                                                                                                                                                                                 |
| ---------------------------------------------- | ----- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backup/clubs-cover-logo-wip`                  | 1     | 2026-12-14  | WIP backup of the cover/logo work; the real work merged in PR #50. The one commit is a superseded snapshot.                                                                                    |
| `claude/phase-25-feed-redesign`                | 1     | 2026-12-12  | The one commit (`a6dfba8`, admin flags list) was redone and merged via `claude/admin-flags-list-179712812840`; main already holds a newer version, so its diff against main only removes code. |
| `claude/phase-24-approval-1797072269`          | 1     | 2026-12-12  | Its one commit (`97bd341`) is cherry-picked onto `claude/phase-27-stabilisation`. Delete after the Phase 27 PR merges.                                                                         |
| `claude/lucid-rubin-foq2uj`                    | 0     | 2026-12-17  | PR #51 merged.                                                                                                                                                                                 |
| `claude/clubs-cover-logo`                      | 0     | 2026-12-14  | PR #50 merged.                                                                                                                                                                                 |
| `feature/phase-26-college-clubs`               | 0     | 2026-12-13  | PR #48 merged.                                                                                                                                                                                 |
| `claude/feed-tab-switch-fix-1797130371`        | 0     | 2026-12-13  | Merged.                                                                                                                                                                                        |
| `claude/admin-flags-list-179712812840`         | 0     | 2026-12-13  | Merged.                                                                                                                                                                                        |
| `claude/account-deletion-resignup`             | 0     | 2026-12-12  | Merged.                                                                                                                                                                                        |
| `claude/phase-24-discovery-onboarding`         | 0     | 2026-12-12  | PR #42 merged.                                                                                                                                                                                 |
| `claude/signout-fix-17970497357053`            | 0     | 2026-12-12  | Merged.                                                                                                                                                                                        |
| `claude/fix-free-start-command`                | 0     | 2026-12-10  | Merged.                                                                                                                                                                                        |
| `claude/free-start-script`                     | 0     | 2026-12-10  | Merged.                                                                                                                                                                                        |
| `claude/render-env-fix`                        | 0     | 2026-12-10  | Merged.                                                                                                                                                                                        |
| `claude/production-without-paid-services`      | 0     | 2026-12-10  | Merged.                                                                                                                                                                                        |
| `claude/phase-23-followups`                    | 0     | 2026-12-10  | Merged.                                                                                                                                                                                        |
| `claude/phase-23-events`                       | 0     | 2026-12-07  | PR #25 merged.                                                                                                                                                                                 |
| `claude/phase-22-chat-games`                   | 0     | 2026-12-07  | PR #23 merged.                                                                                                                                                                                 |
| `claude/phase-21-search`                       | 0     | 2026-12-07  | PR #22 merged.                                                                                                                                                                                 |
| `claude/phase-20-profile-privacy`              | 0     | 2026-12-07  | PR #21 merged.                                                                                                                                                                                 |
| `claude/phase-19-gossip`                       | 0     | 2026-12-07  | Merged.                                                                                                                                                                                        |
| `claude/radar-abuse-deflake-and-prompt-review` | 0     | 2026-12-07  | Merged.                                                                                                                                                                                        |

## Keep

| Branch                          | Why               |
| ------------------------------- | ----------------- |
| `main`                          | Default branch.   |
| `claude/phase-27-stabilisation` | Open Phase 27 PR. |

Note: the agent proxy in Claude's cloud sessions refuses branch deletion, so this has to be done
by the owner.
