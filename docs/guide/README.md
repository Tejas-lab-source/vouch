# The Vouch beginner guide

This folder explains the whole Vouch project for someone who knows basic JavaScript but has never
seen this code. Every statement was checked against the real code. Where the code and an older
document disagree, the guide follows the code and lists the difference in
[08-known-issues.md](08-known-issues.md).

**What is Vouch?** A dating and campus app for verified college students in India. Students sign
up with a college email (or a face check), make a profile, see other students in a deck, match,
chat, and can report or block anyone. Staff use an admin console to keep it safe.

## How to read this guide

Read in this order the first time:

1. [01-system-overview.md](01-system-overview.md): the big picture. Which programs exist and how they talk.
2. [02-tech-and-services.md](02-tech-and-services.md): the technologies and outside services, and why each one is used.
3. [03-database.md](03-database.md): the tables, Redis keys and file storage.
4. [04-full-journey.md](04-full-journey.md): one student, "Aarav", from the landing page to deleting his account. The best page to see how everything fits.
5. [00-feature-list.md](00-feature-list.md): every feature, with its status and flag. Then open the feature pages you care about.
6. [05-security-and-privacy.md](05-security-and-privacy.md): tokens, encryption, face data, rate limits and permissions.
7. [06-run-and-debug.md](06-run-and-debug.md): run it on your computer and trace a request.
8. [07-glossary.md](07-glossary.md): keep this open. Every technical word in one line.
9. [08-known-issues.md](08-known-issues.md): unfinished parts, mismatches and weak points.

[PROGRESS.md](PROGRESS.md) is the checklist used while writing the guide.

## How each feature page is laid out

Every page in `features/` has the same 12 sections, so you always know where to look:

1. What it does
2. Status and flag
3. What the user sees
4. Sequence diagram
5. Full code flow (file → function → input → work → output → next call)
6. Data flow with fake examples
7. Tables and Redis keys
8. External services
9. Security checks and limits
10. What can go wrong
11. Tests that cover it
12. Summary in 5 lines

**Status words:** **Working** means on by default in the code. **Built but switched off** means
the code is complete but its flag is off by default. **Partly built** means some parts are missing.
The status is always the **code default**. The real production flags are set in the admin console
and could not be seen while writing this guide.

## All features

| 01 | [Sign-up with a college email](features/01-sign-up-college-email.md) | Working |
| 02 | [Sign-up with a face check (no college email)](features/02-sign-up-face-check.md) | Built but switched off |
| 03 | [Student ID card check](features/03-id-card-verification.md) | Working (needs a moderator to review) |
| 04 | [Sign-in and sessions](features/04-sign-in-and-sessions.md) | Working |
| 05 | [Student status and graduation](features/05-student-status-and-graduation.md) | Working |
| 06 | [Consents and the privacy notice](features/06-consents-and-privacy-notice.md) | Working |
| 07 | [Campus](features/07-campus.md) | Built but switched off |
| 08 | [Onboarding](features/08-onboarding.md) | Working (v1); v2 built but switched off |
| 09 | [Profiles](features/09-profiles.md) | Working |
| 10 | [Photos and moderation](features/10-photos-and-moderation.md) | Working |
| 11 | [Profile privacy (public or private)](features/11-profile-privacy.md) | Built but switched off |
| 12 | [Discovery and recommendations (the deck)](features/12-discovery-and-recommendations.md) | Working; learning and CF off |
| 13 | [Discovery settings and clusters](features/13-discovery-settings-and-clusters.md) | Settings working; filter and clusters switched off |
| 14 | [Swipes and likes](features/14-swipes-and-likes.md) | Working |
| 15 | [Matches](features/15-matches.md) | Working |
| 16 | [Chat](features/16-chat.md) | Working |
| 17 | [Chat games](features/17-chat-games.md) | Built but switched off |
| 18 | [Club feed](features/18-club-feed.md) | Built but switched off |
| 19 | [Clubs (access, pages, members and handovers)](features/19-clubs.md) | Built but switched off |
| 20 | [College Hub](features/20-college-hub.md) | Built but switched off |
| 21 | [Events (student meet-ups)](features/21-events.md) | Built but switched off |
| 22 | [Gossip (anonymous campus posts)](features/22-gossip.md) | Built but switched off |
| 23 | [Radar (who is nearby on campus)](features/23-radar.md) | Built but switched off |
| 24 | [People search](features/24-search.md) | Built but switched off |
| 25 | [Notifications (push and staff email)](features/25-notifications.md) | Working (push only goes out when `PUSH_PROVIDER=expo`) |
| 26 | [Blocks](features/26-blocks.md) | Working |
| 27 | [Reports and warnings](features/27-reports-and-warnings.md) | Working |
| 28 | [Bans, feature restrictions and appeals](features/28-bans-restrictions-appeals.md) | Working |
| 29 | [Account deletion and data export](features/29-account-deletion-and-export.md) | Working |
| 30 | [Grievances and lawful requests](features/30-grievances-and-lawful-requests.md) | Working |
| 31 | [Safety help, in-chat tips and safety notices](features/31-safety-help-and-notices.md) | Working |
| 32 | [Appearance (theme) and language](features/32-appearance-and-language.md) | Working (theme); Partly built (language) |
| 33 | [Landing page](features/33-landing-page.md) | Working |
| 34 | [Admin console (sign-in, panels, users, flags, audit log)](features/34-admin-console.md) | Working |
| 35 | [Admin verification queues](features/35-admin-verification-queues.md) | Working |
| 36 | [App config and feature flags](features/36-app-config.md) | Working |
| 37 | [Background jobs, schedules and the outbox](features/37-background-jobs.md) | Working |
| 38 | [Operator scripts](features/38-operator-scripts.md) | Working |
| 39 | [Health checks, metrics, logs and error tracking](features/39-health-and-monitoring.md) | Working |
| 40 | [Free now and Meet here (meet on campus without location)](features/40-free-now-and-meet-here.md) | Built but switched off |

## Tips

- File paths and function names are given instead of line numbers, because line numbers change.
  Search for the function name in your editor.
- All people, emails and ids in the examples are fake.
- Diagrams are written in Mermaid, so GitHub shows them as pictures.
