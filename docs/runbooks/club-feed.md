# Runbook — the club feed flag (Phase 15B)

The club feed (Feed tab, club pages, club access requests, posting) is controlled by one runtime
feature flag, **`club.feed`** (owner decision D1, ADR 0043). No redeploy is needed for any step
below; flag changes take effect within 30 s (the flag cache).

## Defaults

| Environment       | `FEED_ENABLED` (render.yaml)               | With no stored `club.feed` flag |
| ----------------- | ------------------------------------------ | ------------------------------- |
| Code default      | `false` (Phase 27)                         | Off for everyone                |
| Development, test | `true` (.env.example, test and e2e stacks) | On for everyone                 |
| Staging           | `true`                                     | On for everyone                 |
| Production        | `false`                                    | Off for everyone                |

Once a `club.feed` flag is stored, it decides, and `FEED_ENABLED` is ignored.

When the feed is off for a user, every club route answers `FEATURE_DISABLED` and the clients hide
the Feed tab and the "Get club access" row (`GET /v1/config` → `flags["club.feed"]`).

## Try it in production with test accounts (allowlist)

1. Find each test account's **public id** (admin console → Users, or the profile link).
2. Admin console → **Flags** → `club.feed` → enabled, with one rule:
   `{ "type": "users", "publicIds": ["<public id 1>", "<public id 2>"] }`
   (at most 500 ids). Saving is audited.
   - SQL alternative (Render shell, `psql "$DATABASE_URL"`):
     `INSERT INTO platform.feature_flags (key, enabled, rules) VALUES ('club.feed', true, '[{"type":"users","publicIds":["<id>"]}]') ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, rules = EXCLUDED.rules, updated_at = now();`
3. Within 30 s, those accounts see the Feed tab; everyone else does not.
4. To add or remove a tester, edit the `publicIds` list.

## Turn it on for everyone (launch)

Only after the club posting terms (C3) and the lawyer's review are done.

1. Admin console → Flags → `club.feed` → enabled, **remove all rules**. Saving is audited.
   - Or campus by campus: one `campus` rule with the college ids.
2. Record the change (date, who, why) in the launch checklist.
3. Optional, at the next deploy: set `FEED_ENABLED=true` in production so the default matches.

## Turn it off (incident)

Admin console → Flags → `club.feed` → disabled (or add a `killSwitch` rule). Within 30 s every
club route answers `FEATURE_DISABLED` and the tab disappears. Data is kept; grants keep running
out on schedule; the daily `clubs.tick` keeps deleting proofs on time.
