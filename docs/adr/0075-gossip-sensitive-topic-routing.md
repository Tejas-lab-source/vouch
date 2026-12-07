# ADR 0075: Gossip sensitive-topic routing (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

When a post is not published, what the poster sees matters. Someone writing about being assaulted or about hurting themselves is not a rule-breaker. Someone writing a threat is a safety case.

## Decision

Every blocked or held post gets a **reason category** (stored on the post; the poster sees only the screen for it):

| Category                              | Published? | What the poster sees                                                                                                                                                                                                                                                  | Staff                                                                       |
| ------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `sexual_violence`                     | never      | A kind screen: "You are not in trouble. This is not something we can post, but you can get support." Support options from config: the college's Internal Complaints Committee, women's helplines, the Vouch safety help page, a private report option. Never shaming. | Review queue (not urgent)                                                   |
| `self_harm`                           | never      | Helpline resources immediately. Numbers come from `GOSSIP_SUPPORT_*` config; nothing is hard-coded.                                                                                                                                                                   | Review queue                                                                |
| `threat`                              | never      | "This breaks community rules."                                                                                                                                                                                                                                        | **Urgent** queue, evidence under a legal hold, `ADMIN_ALERT_EMAIL` notified |
| `hate`, `harassment`                  | never      | Generic "This breaks community rules."                                                                                                                                                                                                                                | Review queue                                                                |
| `identity` (names, numbers, links)    | never      | Which rule (names, phone numbers, links, roll numbers) so the person can fix it.                                                                                                                                                                                      | none                                                                        |
| `held` (uncertain, or a check failed) | not yet    | "Your post is under review."                                                                                                                                                                                                                                          | Review queue                                                                |

Model scores, thresholds and exact blocked words are never shown, logged or returned.

**Repeat attempts.** `GOSSIP_AUTORESTRICT_BLOCKED` (default 3) blocked posts within 24 hours restrict the person from Gossip through the Phase 18 mechanism (`safety.restrictions.autoRestrict`, `feature = 'gossip'`). The restriction goes to the existing review queue and the person sees the generic "not available right now". Posts that are `identity` blocks or support-routed (`sexual_violence`, `self_harm`) do **not** count towards it: a person in distress is not penalised.

**Support content** comes from configuration (`GOSSIP_SUPPORT_*`) and is served by the API as data. If none is configured the screen shows the Vouch support address (`SUPPORT_EMAIL`).

## Alternatives considered

- One generic "blocked" screen: cruel to someone disclosing assault or self-harm.
- Counting every block towards restriction: would punish people in distress.

## Consequences

- The support copy and numbers need an owner decision before launch (checklist).
- Moderators handling the urgent queue need coverage (runbook).
