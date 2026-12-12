# Runbook — Discovery clusters, the college filter and the new onboarding (Phase 24)

Phase 24 ships behind three runtime flags, all **off in production**:

| Flag                          | Env default (render.yaml, render.free.yaml) | What it turns on                                                                                              |
| ----------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `discovery.clusters.v1`       | `DISCOVERY_CLUSTERS_ENABLED=false`          | Choosing another campus cluster to discover in ("visiting"), the visiting label on cards (ADR 0113).          |
| `discovery.college_filter.v1` | `DISCOVERY_COLLEGE_FILTER_ENABLED=false`    | The "Show me" filter on Discover and "Who can see my profile" in Settings (ADR 0115).                         |
| `onboarding.v2`               | `ONBOARDING_V2_ENABLED=false`               | First name at sign-up, the read-only verified college, pending access, hub, success screen (ADRs 0117, 0118). |

Once a flag is stored in the admin console (Flags) it decides and the env value is ignored. Flags are evaluated per
viewer and fail closed; a change reaches everyone within 30 s. No redeploy is needed.

What is **always on**, whatever the flags (the safety part of Phase 24):

- The college split (`college_filter` / `college_visibility`) and its backfill from `only_my_college`; the legacy
  `onlyMyCollege` setting writes both.
- Deck versioning: a deck built for older settings is never served (ADR 0114).
- The rebuild triggers and debounce (ADR 0120).
- Under-18 profiles are never active; pending, hidden, banned and deleted users are never in Discover.
- The server gates for pending profiles: deck cards, swipes, Search, Radar, Gossip posts and reactions, and event
  joins answer `PROFILE_INCOMPLETE` (D6).
- D15: when a college moves cluster, its students' home cluster follows (job `profiles.collegeClusters`, every 10 min).

Tunables (env, defaults): `DISCOVERY_CLUSTER_MIN_ACTIVE` 30 (active home profiles a cluster needs before others may
choose it; the home cluster is always selectable), `DISCOVERY_CLUSTER_SWITCH_PER_DAY` 10, `DISCOVERY_REBUILD_DEBOUNCE_SECONDS` 30.

## Before turning anything on (checklist)

1. **Colleges and clusters in production.** In the database, check every active college has the right cluster:
   `SELECT c.name, c.short_name, k.name AS cluster, k.city FROM platform.colleges c JOIN platform.campus_clusters k ON k.id = c.cluster_id WHERE c.active ORDER BY k.name;`
   Every college should have a short name (it is shown as "Visiting from <short name>"). Fix a wrong cluster with
   the college-move script (below), never with a raw `UPDATE` (students would keep the old cluster).
2. **Live flag values.** Admin console → Flags: confirm the three flags are absent or disabled, and
   `DISCOVERY_*`/`ONBOARDING_V2_ENABLED` are `false` in the Render dashboard.
3. **Privacy notice.** The draft section `docs/legal/privacy-notice-discovery-draft.md` is marked "DRAFT — pending
   lawyer review". `PRIVACY_NOTICE_VERSION` is **not** changed by Phase 24; bump it only if the lawyer asks.
4. **Dashboard and alerts.** Run `node infra/grafana/sync.js` so **Vouch — Discovery clusters
   and onboarding** and the two alerts below exist.

## Turning on (allowlist first)

Order: `discovery.college_filter.v1` → `onboarding.v2` → `discovery.clusters.v1`.

1. Admin console → Flags → the flag → enabled, with one rule `{ "type": "users", "publicIds": ["<id1>", …] }`.
2. Watch the dashboard for a day: stale discards, build failures, automatic changes, the funnel.
3. Widen to everyone only with the owner's approval.

## Kill switches

- **Clusters misbehaving** (wrong people across campuses, build failures after switches): disable
  `discovery.clusters.v1`. Everyone's effective cluster becomes their home cluster at once (the read check and the
  builder both evaluate the flag per viewer); stored choices are kept and come back if the flag returns. Decks built for
  a visited cluster fail the version check or the read check and are rebuilt.
- **Filter UI confusing**: disable `discovery.college_filter.v1`. The settings stay enforced on the server; only the UI
  hides. Settings → Privacy falls back to the single "Only my college" switch.
- **Onboarding problems**: disable `onboarding.v2`. Pending users are sent back to the onboarding screens; sign-up no
  longer asks for a first name. Already-activated profiles are unaffected.

## Moving a college to another cluster (D15)

```bash
cd apps/api && node scripts/college-move.js --college <college id> --cluster "<cluster name>" --city "<city>"
```

The script creates the cluster if it does not exist and moves the college. Within 10 minutes the
`profiles.collegeClusters` job moves its students' home cluster, clears a discovery choice that pointed at the new
home, bumps their settings version (their decks are dropped and rebuilt) and counts
`vouch_discovery_college_cluster_syncs_total`. A student who was discovering in a cluster that no longer exists sees
"The campus you were discovering in is no longer available" once.

## Alerts

| Alert                                        | Means                                                                  | Do                                                                                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vouch-deck-stale-discards` (> 30/min, 10 m) | Many decks thrown away because settings changed while built or served. | Check switch volume on the dashboard; a scripted client or a loop in a client. Lower `DISCOVERY_CLUSTER_SWITCH_PER_DAY` or disable the cluster flag. |
| `vouch-deck-build-failures-after-switch`     | Builds with reason `settings_changed` keep throwing.                   | Read the worker log for `discovery.buildDeck`; disable `discovery.clusters.v1` while fixing. Safety is unaffected: a failed build serves nothing.    |

## Metrics

- `vouch_profile_funnel{stage}` — pending, active, hidden, activated, activationSeen (totals, every 10 min).
- `vouch_discovery_cluster_switches_total{to}` — `home` or `other`; never a cluster name.
- `vouch_discovery_college_filter_changes_total{value,auto}`, `vouch_discovery_auto_changed_total{field}`.
- `vouch_deck_stale_discards_total{stage}` — `build` (refused write) or `serve` (version mismatch on read).
- `vouch_deck_build_failures_total{reason}`.
- `vouch_discovery_college_cluster_syncs_total`.

No metric carries a person, a college or a cluster name, and no count of people in a cluster is ever shown to students.
