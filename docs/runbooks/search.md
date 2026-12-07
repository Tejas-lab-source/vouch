# Runbook — People Search (Phase 21)

Search is controlled by two runtime flags: **`search.v1`** (the whole feature) and **`search.cross_college`** (whether
`all_colleges` reaches other colleges). Both are **off in production** until the owner has the legal review
(`docs/legal/privacy-notice-search-draft.md`) and the two production secrets in place. No redeploy is needed for the
steps below; flag changes take effect within 30 s.

## Defaults

| Environment       | `SEARCH_ENABLED` / `SEARCH_CROSS_COLLEGE_ENABLED` (render.yaml)    | With no stored flag |
| ----------------- | ------------------------------------------------------------------ | ------------------- |
| Development, test | `false` default; tests and the e2e stack set `SEARCH_ENABLED=true` | Off unless set      |
| Production        | `false` / `false`                                                  | Off for everyone    |

Once a `search.v1` (or `search.cross_college`) flag is stored, it decides and the env value is ignored. Both appear in
the admin console (Flags). While `search.v1` is off every Search route answers `FEATURE_DISABLED` and the apps hide
the Search tab, the onboarding choice and the Settings row.

Tunable limits (env, defaults): `SEARCH_PER_DAY` 30, `SEARCH_PER_MINUTE` 6, `SEARCH_LIKES_PER_DAY` 20,
`SEARCH_LIKE_WEEKS_PER_TARGET` 1, `SEARCH_LOG_RETENTION_DAYS` 30, `SEARCH_ANOMALY_SAME_TARGET` 5,
`SEARCH_ANOMALY_BLOCKER_HITS` 2, `SEARCH_ANOMALY_VARIANTS` 8, `SEARCH_ANOMALY_LIMIT_HITS` 5,
`SEARCH_ANOMALY_RESTRICT_COUNT` 3. The page size (20) and page count (2) are not configurable.

## Turning Search on (allowlist first)

1. Generate the two secrets with `node scripts/gen-secrets.js` and set them in the Render dashboard (they are
   `sync: false`): **`SEARCH_RANK_SECRET`** (the stable tie-break of results) and **`SEARCH_LOG_SECRET`** (the keyed
   hash of a query shape in the activity log). Both at least 32 characters, **never reused for anything else**. The
   API refuses to start with `SEARCH_ENABLED=true` in production without them.
2. Set `SUPPORT_EMAIL` to a real, monitored address (shown to restricted students).
3. Privacy notice: `PRIVACY_NOTICE_VERSION` is **not** changed by Phase 21. Bump it only if the lawyer says a global
   re-acceptance is needed; the draft section is `docs/legal/privacy-notice-search-draft.md`.
4. Admin console → **Flags** → `search.v1` → enabled, with one rule
   `{ "type": "users", "publicIds": ["<id1>", "<id2>"] }` (up to 500). Saving is audited.
5. Everyone starts as **"Nobody"** (existing users are migrated that way and see a one-time prompt; new users must
   choose in onboarding). Search is empty until people choose, so ask the beta group to choose **My college**.
6. Watch Grafana (**Vouch — Search**) and the alerts below while the allowlist uses it. Widen the rule only after the
   owner approves.
7. `search.cross_college` stays off until the owner decides otherwise. With it off, `all_colleges` behaves like
   `my_college` and the college filter lists only the searcher's own college. Turning it on needs no migration.

## Kill switch

Admin console → **Flags** → `search.v1` → **off** (or delete the allowlist rule). Within 30 s every Search route
answers `FEATURE_DISABLED` and the apps hide Search. Nothing a person typed is stored, so nothing needs to be
cleaned up. To also drop the short-lived Redis state (who was shown to whom for the last hour, like counters):

```bash
redis-cli --scan --pattern 'search:*' | xargs -r redis-cli del
```

To end only the cross-college reach, turn **`search.cross_college`** off: people with `all_colleges` become findable
within their own college only, at once.

## A stalking report (someone says they are being searched for)

1. Take the report as any safety report (`docs/runbooks/incident.md` for urgent threats). **Do not tell the reporter
   who searched them**: nobody can see who searched whom, and the product has no such record by design.
2. Tell them the two things that work at once: set **Settings → Privacy → Who can find me in Search → Nobody**
   (effective immediately), and **block** the person (a blocked person never sees them in any search).
3. Admin → **Users** → look the _reported_ person up (their discoverability is on the user panel). Open
   **Search: patterns to review** and look for open flags on that person.
4. If a flag exists, open the audited detail (admin role only; it is written to the audit log and to the personal-data
   access log with purpose `search_review`). It shows when and how many filters each recent search used and which
   people (at most 3) a narrow search resolved to. It never shows a query.
5. Restrict Search for the person if the pattern fits (below). A restricted person sees a generic "not available for
   you right now" message and is told no reason.
6. Record what was decided in the audit note. If the conduct is serious or illegal, follow the lawful-request /
   escalation steps in `docs/runbooks/lawful-requests.md`.

## Anomaly review

Admin → **Search: patterns to review** (moderator and admin). Each row is a person, a pattern and a count; there is
no query, filter or target in the list.

| Pattern             | Meaning                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| `same_target`       | Narrow searches resolved to the same person again and again (default 5 in 24 h) |
| `blocked_or_passed` | Searching for someone who blocked or passed them (default 2 in 24 h)            |
| `variant_burst`     | Many different shapes of query in a short time (default 8 in 10 minutes)        |
| `limit_hits`        | Repeatedly running into the search limits (default 5 in 24 h)                   |

A flag is raised once per pattern per day. **`SEARCH_ANOMALY_RESTRICT_COUNT` flags (default 3) within 7 days
restrict Search automatically** (safety applies a Phase 18 feature restriction, `feature = 'search'`, source `auto`,
review `pending`). Review by opening the detail if needed, then **Mark reviewed** with a note. Marking reviewed does
not lift a restriction.

## Restrict or lift

Admin → **Restrictions** (the same panel as Radar and Gossip). Filter by feature `search`. **Lift** ends it
immediately; **Restrict** starts a manual one (with a reason, audited). While restricted, search and like answer
`FEATURE_RESTRICTED` with the generic message; settings and the person's own discoverability still work.

## Rebuilding the name index

The name key is an index on a function of the profile name (`profiles.search_norm`, trigram GIN
`profiles_search_name_trgm`); nothing is stored beside it, so a name change is searchable at once. If the index is ever
suspected corrupt, or the normalisation changes:

```sql
REINDEX INDEX CONCURRENTLY profiles.profiles_search_name_trgm;
```

If the normalisation changes, change **both** `profiles.search_norm` (a new expand-only migration) and
`apps/api/src/modules/search/domain/name.js` together; `behaviour.integration.test.js` compares them on a corpus.

## Alerts and dashboards

Grafana **Vouch — Search**: requests and status codes, p95 of `GET /v1/search/people`, searches by outcome, the
zero-result share, likes and matches that began in Search, abuse flags by kind, automatic restrictions, the anomaly
queue and who can be found by choice.

- **Search p95 above 800 ms** (10 min): check Postgres load and the trigram index; the candidate query is capped at 300
  rows. Consider lowering `SEARCH_PER_MINUTE`, or switch Search off while investigating.
- **Search anomaly review queue above 10** (1 h): open the queue and review; a large burst can also mean a scraper,
  in which case restrict the people involved and consider the kill switch.

## Rotating the secrets

`SEARCH_RANK_SECRET`: rotating only reshuffles the tie-break order. `SEARCH_LOG_SECRET`: rotating makes old activity
hashes unmatchable, so repeat-pattern detection starts again; the activity table is purged after 30 days anyway.
Rotate both after any suspected leak, then restart the API and worker.

## Retention

`search.purgeActivity` runs daily and deletes activity rows older than `SEARCH_LOG_RETENTION_DAYS` (30) and reviewed
anomalies older than the same period. Deleting an account removes the person's settings, activity and anomalies.
