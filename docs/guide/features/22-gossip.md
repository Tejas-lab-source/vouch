# Feature 22 · Gossip (anonymous campus posts)

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Gossip lets verified students post short anonymous messages for their college, under a nickname
such as "Canteen Owl". Other students see them for 7 days and can react or report. Because
anonymous posts can hurt people, every post passes **three checks** before anyone sees it: real
names of students at the college, a blocklist of bad words, and an AI text-moderation service.
If any check cannot run, the post is held for a person. This is called **fail closed**.

## 2. Status and flag

**Status: Built but switched off.** `gossip.v1` (`GOSSIP_ENABLED`, default false). Other code
defaults (`packages/contracts/src/env.js`):

| Setting                                            | Default                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `TEXT_MODERATION_PROVIDER`                         | `fake`. Production refuses to start with gossip on unless it is `openai` with a key |
| `GOSSIP_POSTS_PER_DAY` / `GOSSIP_COOLDOWN_MINUTES` | 3 / 10                                                                              |
| `GOSSIP_MIN_CHARS` / `GOSSIP_MAX_CHARS`            | 10 / 500                                                                            |
| `GOSSIP_MIN_ACCOUNT_AGE_DAYS`                      | 7                                                                                   |
| `GOSSIP_POST_TTL_HOURS`                            | 168 (7 days)                                                                        |
| `GOSSIP_REPORTS_HIDE_WEIGHT`                       | 3 (enough weighted reports hide a post)                                             |
| `GOSSIP_AUTORESTRICT_BLOCKED`                      | 3 blocked posts in a day restrict the author                                        |
| `GOSSIP_MODERATION_DAILY_QUOTA`                    | a daily cap on AI calls (past it, posts are held)                                   |
| `GOSSIP_BLOCKED_RETENTION_DAYS`                    | 30                                                                                  |

Gossip also needs its own consent ([feature 06](06-consents-and-privacy-notice.md)). I cannot see
the production Admin flags; these are the code defaults only.

## 3. What the user sees

1. On the Gossip page (`GossipPage`) they are asked to accept the gossip rules once.
2. They pick a nickname from a list and type a post. While typing, hints warn about real names
   (`useGossipHints` → precheck).
3. After posting, they see it as "Checking…". A few seconds later it is live, or it says it was
   not published.
4. Others see live posts from their college (`GossipCard`), react, or report with a reason.
5. Posts about self-harm or sexual violence show support links (`useGossipSupport`).
6. "My posts" lists their own posts with their status. They can delete them.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant U as Student app
  participant A as API gossip
  participant L as Layer 1 (names + blocklist)
  participant P as Postgres
  participant Q as Queue
  participant M as OpenAI moderation
  U->>A: POST /v1/gossip/posts {postId, nickname, body}
  A->>A: gate, consent, account age, rate limit, length
  A->>L: identity filter and blocklist
  A->>P: insert post (pending, held or blocked)
  A->>Q: gossip.moderate {postId}
  A-->>U: post status pending
  Q->>M: classify(body)
  M-->>Q: category scores
  Q->>Q: decideFromModel (pass, hold or block)
  Q->>P: make live (expires in 7 days) or hold or block
```

## 5. Full code flow

1. **Web:** `apps/web/src/pages/gossip/GossipPage.jsx` uses the hooks in
   `packages/features-core/src/gossip/index.js`: `useGossipEnabled`, `useGossipConsent`,
   `useGossipNicknames`, `useGossipHints`, `useCreateGossipPost`, `useGossipPosts`,
   `useGossipReaction` and `useReportGossipPost`.
2. **The gate:** `gate(ctx)` in `apps/api/src/modules/gossip/application/posts.js`: signed in,
   active, verified, and `gossip.v1` on. Gossip routes are student-only. `refuseIfRestricted`
   refuses people with a gossip restriction ([feature 28](28-bans-restrictions-appeals.md)).
3. **Precheck while typing:** `PUT /v1/gossip/precheck` → `gossip.precheck` → `layer1.identityIssues` returns hints about real
   names, without saving anything. It has its own rate limit.
4. **Create:** `POST /v1/gossip/posts` → `gossip.createPost`:
   - Active profile, gossip consent (`CONSENT_REQUIRED`), account age (`GOSSIP_ACCOUNT_TOO_NEW`).
   - Rate limit `gossip:post:{uid}`. Length 10 to 500 characters and no control characters
     (`VALIDATION_FAILED`).
   - **Layer 1 and 1b** (`apps/api/src/modules/gossip/application/layer1.js` → `check`): the
     identity filter (`apps/api/src/modules/gossip/domain/identity-filter.js`) looks for real first
     names of students at the college, read from the published profile view and cached for a short
     time, never stored. The blocklist (`apps/api/src/modules/gossip/domain/blocklist.js`, text
     made comparable by `normalise.js`) looks for bad terms. If either cannot load, the result is
     `unavailable` and the post is held.
   - In a transaction: lock the author, return the old post for a retried `postId`, check the
     nickname is allowed, then the daily limit (`GOSSIP_DAILY_LIMIT`) and cooldown
     (`GOSSIP_COOLDOWN`). Insert into `gossip.posts` with status `pending`, `held` or `blocked`.
   - Blocked → `gossip.post_blocked.v1` (and `gossip.threat_blocked.v1` for a threat, which puts
     the post under a legal hold). Held → `gossip.post_held.v1`.
   - Pending → queue the job `gossip.moderate`. If queueing fails, a sweep holds the post later.
5. **Layer 2 (the job):** `moderate` (`posts.js`):
   - Daily quota `gossip:moderation:daily`. Past it → hold (this stops a flood from running up the
     bill).
   - `moderation.classify(body)`: the adapter `apps/api/src/modules/gossip/adapters/moderation/openai.js`
     calls `https://api.openai.com/v1/moderations`, or `fake.js` in development. Errors are retried,
     then the post is held.
   - `decideFromModel` (`apps/api/src/modules/gossip/domain/model-result.js`) compares the scores
     with `GOSSIP_MODERATION_BLOCK_SCORE` (0.5) and `GOSSIP_MODERATION_HOLD_SCORE` (0.15).
   - Block → `blockPending`. Threats are kept under a legal hold, and other blocked posts are
     deleted after 30 days. `afterBlock` restricts an author with 3 blocked posts in a day
     (`safety.restrictions.autoRestrict`).
   - Pass → `publish`: checks the author is not banned or restricted, runs layer 1 again if the
     blocklist changed, then `makeLive` with an expiry 7 days later → `gossip.post_live.v1`.
6. **Read:** `GET /v1/gossip` → `gossip.list` → `stores.posts.feed` for the viewer's college (or campus with
   `campus: 'mine'`), without posts from blocked people (`withoutBlocked`) and with reaction counts.
   Authors are never shown. Rate limit `GOSSIP_READ_PER_MINUTE`.
7. **React:** `gossip.putReaction` / `gossip.deleteReaction` (`gossip.reactions`).
8. **Report:** `gossip.report`: rate limited. The answer is always the same, so nobody can tell if a
   report counted. Each report is weighted by the reporter's trust (`safety.reporterWeights`). When
   the weight reaches 3, the post is hidden → `gossip.post_hidden.v1`.
9. **Threat alert:** notifications `onGossipThreat` emails `[URGENT] Gossip post blocked for a
threat` to the alert address (or logs a warning if none is set).
10. **Staff:** `apps/api/src/modules/gossip/application/staff.js`: review held posts, remove,
    legal hold, **reveal author** (needs a reason; written to `platform.pii_access_log` and the
    audit log in one transaction), nicknames and the blocklist. A blocklist change queues
    `gossip.rescan` to check live posts again.
11. **Jobs:** `gossip.tick` (every 10 minutes: expire posts, hold stale pending posts, gauges) and
    `gossip.nightly` (`17 3 * * *`: purge old posts). Consent withdrawal and account deletion call
    `onUserErased` (`apps/api/src/modules/gossip/application/lifecycle.js`).

## 6. Data flow with fake examples

```json
{
  "postId": "g-1…",
  "nickname": "Canteen Owl",
  "body": "The new library cafe has the best chai on campus!"
}
```

The answer: `{ "id": "g-1…", "nickname": "Canteen Owl", "status": "pending", … }`. A minute later
`GET /v1/gossip` shows it with `status: "live"` and an `expiresAt` 7 days later.

What goes to OpenAI: only the post text, as `{ "model": "…", "input": "The new library cafe…" }`.
No name, id or college.

## 7. Tables and Redis keys

`gossip.posts`, `gossip.reactions`, `gossip.reports`, `gossip.nicknames`,
`gossip.college_nicknames`, `gossip.college_rules`, `gossip.blocklist_terms`,
`gossip.blocklist_state`, `gossip.settings`, `platform.pii_access_log` and `admin.audit_log`.
Redis: `gossip:post:{uid}`, `gossip:report:{uid}`, `gossip:moderation:daily` and the name cache.

## 8. External services

OpenAI Moderation API (text only). If it is down or the quota is used up, posts are **held** for a
person, never published unchecked. Email for threat alerts.

## 9. Security checks and limits

- Three layers: real names, blocklist and AI. Anything that cannot be checked is held.
- Authors are never shown. Staff can reveal one only with a reason, and it is logged.
- 3 posts a day, a 10-minute cooldown, and a 7-day account age.
- Weighted reports hide posts. Repeat offenders are restricted automatically.
- Threats are kept for the law and trigger an urgent email.
- Logs never contain post text, author ids or provider answers.

## 10. What can go wrong

| Problem                | Code                                     | User sees                          |
| ---------------------- | ---------------------------------------- | ---------------------------------- |
| No consent             | `CONSENT_REQUIRED`                       | The rules screen                   |
| Account too new        | `GOSSIP_ACCOUNT_TOO_NEW`                 | "Try again in a few days"          |
| Daily limit / cooldown | `GOSSIP_DAILY_LIMIT` / `GOSSIP_COOLDOWN` | A wait message (`gossipErrorKind`) |
| AI service down        | —                                        | The post stays "held" for a person |
| Restricted             | `FEATURE_RESTRICTED`                     | Gossip is blocked for them         |

## 11. Tests that cover it

- `apps/api/test/modules/gossip/pipeline.integration.test.js`, `moderation.test.js`,
  `eval.test.js`, `privacy.integration.test.js`, `ops.integration.test.js` and
  `admin-forms.integration.test.js`.
- `apps/web/e2e/gossip.spec.js`.

## 12. Summary

1. Anonymous posts by nickname, for one college, for 7 days. Off by default.
2. Layer 1 checks real names and the blocklist. Layer 2 asks an AI moderation service.
3. Anything that cannot be checked is held (fail closed).
4. Reports are weighted. Enough weight hides a post, and repeat offenders are restricted.
5. Staff can reveal an author only with a reason, and it is logged.
