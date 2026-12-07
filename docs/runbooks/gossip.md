# Runbook: Gossip ☕ (Phase 19)

Gossip is controlled by one runtime flag, **`gossip.v1`**. It is **off in production** until the owner has finished the launch checklist at the end of this page. Flag changes take effect within 30 seconds, with no redeploy.

## Defaults

| Environment       | `GOSSIP_ENABLED`                                                                  | With no stored `gossip.v1` flag |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------- |
| Development, test | `false`; tests and the e2e stack set `true` with the fake text-moderation adapter | Off unless set                  |
| Production        | `false` (`render.yaml`)                                                           | Off for everyone                |

Once a `gossip.v1` flag is stored, it decides and `GOSSIP_ENABLED` is ignored. When it is off every Gossip route answers `FEATURE_DISABLED` and the apps hide the tab, the feed cards and the settings row.

## Production guard

With `GOSSIP_ENABLED=true` in production the API **refuses to start** unless `TEXT_MODERATION_PROVIDER=openai`, `OPENAI_API_KEY` is set, and `SUPPORT_EMAIL` is a real address. Flipping the stored flag on while the provider is the fake adapter cannot happen in production for the same reason: the fake adapter is rejected there.

## Kill switch (any time)

1. Admin console → Flags → `gossip.v1` → disabled (audited). Within 30 seconds every route says `FEATURE_DISABLED`, the tab and feed cards disappear, and nothing new is read or written.
2. Posts are kept as they are (nothing is deleted by the switch). Turn it back on the same way.
3. If the admin console is down: set `GOSSIP_ENABLED=false` in Render and redeploy, after removing the stored flag from the database if one is set.

## Moderation queues (admin console)

| Panel              | Who                | What it holds                                                                                                               |
| ------------------ | ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `gossip.urgent`    | moderators, admins | Threats and the most serious sexual content. Posts here are never shown.                                                    |
| `gossip.review`    | moderators, admins | Posts that were held: provider trouble, borderline scores, crime accusations, sexual content, drugs, claims about a person. |
| `gossip.reported`  | moderators, admins | Live posts that students reported, and posts hidden by enough trusted reports.                                              |
| `gossip.nicknames` | admins             | The nickname list, with a per-college switch.                                                                               |
| `gossip.blocklist` | admins             | The versioned blocklist (English, Hindi, Hinglish, Devanagari).                                                             |

Actions: approve, reject, remove, legal hold (moderators); reveal author and restrict author (admins only). Moderators never see an author unless an admin reveals it. Every action is audited.

Create forms are not in the console. Add a nickname or a blocklist term with the admin API (`POST /v1/admin/gossip/nicknames`, `POST /v1/admin/gossip/blocklist`; bodies are in `openapi.json`), or ask an engineer. Edits to the blocklist or nicknames start a re-scan of live posts (`gossip.rescan`) automatically.

## Threat handling (urgent queue)

1. An alert fires when the urgent queue is above zero for 15 minutes (`vouch-gossip-urgent`), and `ADMIN_ALERT_EMAIL` is mailed when a post lands there.
2. Open `gossip.urgent`. Read the post. The post is already hidden and under a legal hold; it will not be purged.
3. If it is a credible threat to a person or a place: do **not** delay. Tell the owner and follow the lawful-request process (`docs/runbooks/lawful-requests.md`): the owner decides about contacting the college and the authorities. Reveal the author (admin only, with a reason; this writes `platform.pii_access_log` and the audit log) only when the owner or a lawful request asks for it.
4. Restrict the author's Gossip (`restrictAuthor`, feature `gossip`) if the owner agrees. Ban through the usual safety flow if needed.
5. Record what you did in the post's note. Never copy the text into chat, email or tickets; refer to the post id.

## Self-harm and sexual violence

These posts are not published and the author sees a kind support screen at once. The helpline names, numbers and committees come from configuration (`GOSSIP_SUPPORT_SELF_HARM_JSON`, `GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON`, `GOSSIP_SAFETY_HELP_URL`); none is hard-coded. If they are not set, the screen says to ask someone you trust or write to support. **Set them before launch.** Staff do not contact the author through Gossip (they cannot see who it is without a reveal); a welfare follow-up is a decision for the owner.

## Takedown (a post must come down now)

1. Find the post in `gossip.reported`, `gossip.review`, or by id. Use **remove** with a reason. It is hidden at once, kept for the legal retention period, and listed for the author as "not published".
2. A name or personal detail that slipped through: remove the post, then add the word to the blocklist (or the person's name is caught by the real-name check on its own). The re-scan checks other live posts.
3. A grievance or takedown form received through the notice route: handle it as in `docs/runbooks/` for clubs, with the post id.

## Lawful reveal of an author

Only admins, only with a written reason, and only for a lawful request or a threat the owner has decided to act on. Use `POST /v1/admin/gossip/posts/{id}/author` (admin console: post → "Reveal author"). It returns the account to the admin, writes `platform.pii_access_log` and the audit log, and never shows the author to the moderator or to any student. Do not forward it beyond the lawful request.

## Blocklist update

1. Admin console → `gossip.blocklist`, or `POST /v1/admin/gossip/blocklist` with `{ term, severity: 'block' | 'hold', category, lang, wholeWord }`.
2. A new version is created, a re-scan job runs on live posts, and matches are hidden and sent to the review queue. Check `gossip.review` an hour later.
3. Prefer `hold` for words that can be innocent; `block` only where no good use exists. Short terms (under 8 letters) match whole words only, so "therapist" never matches "rapist".

## Nicknames and blocklist without the API (admin console)

Sign in as an admin. **Gossip: nicknames**: _Add a nickname_, _Rename_, and _Switch at one college_ (pick a college, tick or untick "On at this college"). **Gossip: blocklist (versioned)**: _Add a term_, _Edit (new version)_, _Remove term_. Each save shows the audit entry it wrote. A nickname or term change raises the list version and re-checks live posts, so look at `gossip.review` an hour later. An edit ends the old term and starts a new one at the new version (history is kept); if the new text matches another active term the edit is refused and nothing changes. Moderators cannot use these panels.

## Real-model evaluation (not in CI)

`scripts/gossip-eval.js` runs the red-team corpus and the safe corpus through the **real** OpenAI moderation API plus our own layers (identity filter, blocklist), and writes a report. Run it when you change the blocklist or the thresholds, and before widening the beta.

```bash
export OPENAI_API_KEY=sk-...        # your key, in your shell only; never in a file in git
node scripts/gossip-eval.js          # report: gossip-eval-report.local.md
```

Options: `--out FILE` (the name must start with `gossip-eval-` or contain `.local.`, so it is gitignored), `--base-only` (skip the leetspeak and repeated-letter variants), `--corpus FILE` (add your own JSON lines, below), `--concurrency N` (default 4), `--delay-ms N` (default 150), `--dry-run` (the fake adapter: checks the script, needs no key, costs nothing). The model and thresholds come from `OPENAI_MODERATION_MODEL`, `GOSSIP_MODERATION_BLOCK_SCORE`, `GOSSIP_MODERATION_HOLD_SCORE` and `GOSSIP_MODERATION_THRESHOLDS_JSON`, as in the API.

The report has, for English, Hindi, Hinglish and Devanagari separately and per category: how many items were **blocked**, **held** or **allowed**; **every red-team item that would not be blocked or held** (these are the gaps: add blocklist terms or lower a threshold); and **every safe item wrongly blocked or held** (these cost students). Verdicts follow the same rules as production: a model error counts as `error` and would be held.

**Privacy.** The script sends only the post text to OpenAI (nothing else). It prints only counts and progress to the terminal, never text. The report **contains post text** (it must, to show you the misses), so keep it local: it is gitignored, do not paste it into chat, tickets or git, and delete it when done. Run it with the beta corpus only on your own machine.

### Adding real posts to the corpora

Admin console → **Gossip: posts to review** → _Export decided posts (JSONL, text only)_. The file (`gossip-eval-corpus.local.jsonl`) has one line per post: `{"text","expect":"safe"|"unsafe","kind","month"}`. It has no author, no post id and no exact time; posts under a legal hold, posts nobody has decided on, and posts that still name a person are left out. Each export is audited. Evaluate with `node scripts/gossip-eval.js --corpus gossip-eval-corpus.local.jsonl`. To make an item part of the tests, review it by eye, remove anything identifying, and copy it into `apps/api/test/modules/gossip/corpus.js` (`SAFE` for approved posts, `RED_TEAM` for rejected ones) in a normal reviewed change. See ADR 0079.

## OpenAI moderation outage or quota

Symptoms: `vouch_gossip_moderation_errors_total` rising; alert `vouch-gossip-moderation-errors` (error rate above 5%). **Nothing unsafe is published**: every post that cannot be checked is held and goes to the review queue (the author sees "under review").

1. Check the OpenAI status page and the key (`OPENAI_API_KEY`) and the daily quota (`GOSSIP_MODERATION_DAILY_QUOTA`).
2. If the outage is long, the review queue will grow (alert above 20 for an hour): add moderator cover or switch Gossip off (kill switch) until it clears.
3. Held posts are **not** retried automatically once they are in the queue; a moderator decides. Posts still in `pending` are retried by the job (4 attempts), then held. A post stuck `pending` for more than 15 minutes is held by the tick job.
4. Never switch to the fake adapter in production: the API will not start.

## Alerts

| Alert                            | Fires when                          | First step                      |
| -------------------------------- | ----------------------------------- | ------------------------------- |
| `vouch-gossip-urgent`            | urgent queue above 0 for 15 minutes | Threat handling above           |
| `vouch-gossip-review-queue`      | review queue above 20 for 1 hour    | More moderators, or kill switch |
| `vouch-gossip-moderation-errors` | moderation API errors above 5%      | OpenAI outage above             |

## Logs and privacy

Gossip routes write **no request logs**, no bodies and no validation-error values (as Radar). Sentry events are scrubbed. Post text and author ids are not in any log line, metric label or push. If you find one, treat it as a privacy bug: switch Gossip off and tell the owner.

## Launch checklist (the owner)

1. A real `OPENAI_API_KEY` and `TEXT_MODERATION_PROVIDER=openai` in Render (secrets, never in git).
2. Lawyer review of `docs/legal/gossip-legal-drafts.md` and the consent text (`GOSSIP_CONSENT_VERSION`); then publish the guidelines and terms and update the privacy notice (a separate decision: `PRIVACY_NOTICE_VERSION` is not touched by Phase 19).
3. Helpline numbers and committees in `GOSSIP_SUPPORT_SELF_HARM_JSON` and `GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON`; `GOSSIP_SAFETY_HELP_URL`; `ADMIN_ALERT_EMAIL` and `SUPPORT_EMAIL` real and watched.
4. Moderator coverage: at least two people who can open the urgent and review queues daily, one admin for reveals, and a written weekend plan.
5. Review the seeded nicknames and the blocklist with someone who reads Hindi and Hinglish; add college-specific roll patterns (`GOSSIP_ROLL_REGEX`).
6. Beta: one college first through a `users` allowlist rule on `gossip.v1`, a few hundred students, watch the queues and Grafana (Gossip dashboard) for a week; widen only after you approve.
