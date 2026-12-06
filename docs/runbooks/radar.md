# Runbook — Vouch Radar (Phase 18)

Radar is controlled by one runtime flag, **`radar.v1`**. It is **off in production** until the owner has the
legal review (`docs/legal/privacy-notice-radar-draft.md`) and the production secrets in place. No redeploy is needed
for the steps below; flag changes take effect within 30 s.

## Defaults

| Environment       | `RADAR_ENABLED` (render.yaml)                       | With no stored `radar.v1` flag |
| ----------------- | --------------------------------------------------- | ------------------------------ |
| Development, test | `false` default; tests and the e2e stack set `true` | Off unless set                 |
| Production        | `false`                                             | Off for everyone               |

To try Radar locally, set `RADAR_ENABLED=true` in your own `.env` (copied from `.env.example`, which keeps it `false`).

Once a `radar.v1` flag is stored, it decides and `RADAR_ENABLED` is ignored. The flag appears in the admin console
(Flags). When it is off, every Radar route answers `FEATURE_DISABLED` and the apps hide the Radar tab and the Radar
settings.

## Turning Radar on (beta allowlist first)

1. Set `SUPPORT_EMAIL` to a real, monitored address (shown to restricted students; the API refuses to start in production with Radar on and a placeholder).
2. Privacy notice: bump `PRIVACY_NOTICE_VERSION` only if the lawyer says a global re-acceptance is needed; otherwise rely on the separate Radar consent (bump `RADAR_CONSENT_VERSION` if the Radar text changes).
3. Production secrets must exist: `RADAR_ZONE_SECRET` and `RADAR_ANGLE_SECRET` (random, at least 32 bytes, **never
   reused for anything else**). The API refuses to start with `RADAR_ENABLED=true` in production without them.
4. Admin console → **Flags** → `radar.v1` → enabled, with one rule
   `{ "type": "users", "publicIds": ["<id1>", "<id2>"] }` (up to 500). Saving is audited.
5. Watch Grafana (Radar panels, `vouch_radar_*`) and `vouch_redis_memory_ratio` while the allowlist uses it.
6. Widen the rule (or remove it) only after the owner approves.

## Kill switch

Admin console → **Flags** → `radar.v1` → **off** (or delete the allowlist rule). Within 30 s every Radar route
answers `FEATURE_DISABLED`, the apps hide Radar, and the live positions expire by themselves (sessions end at their
time; the sweeper `radar.sweep` removes them within a minute). To remove everyone from Radar **immediately**:

```bash
redis-cli --scan --pattern 'radar:*' | xargs -r redis-cli del
```

(Run against the production Redis from a Render shell. Positions exist nowhere else.) The flag off + this command
leaves no live Radar data. Settings and private zones stay in Postgres until a person deletes them or withdraws consent.

## Handling a stalking or safety report

1. Moderator console → **Reports** (context `radar`). A Radar report never contains a position; the reported
   person's profile, history of reports and any restriction are visible.
2. If the situation is urgent, **restrict Radar for that person** (admin: Feature restrictions → create; the
   moderator can then lift or review). Use a clear reason; it is shown to staff only.
3. If several students reported the same person, safety may already have auto-restricted them
   (`RADAR_AUTORESTRICT_REPORTS` = 3 weighted reports in `RADAR_AUTORESTRICT_DAYS` = 7). That appears in
   **Radar restrictions to review** with the weighted reports and, for an anomaly restriction, the discarded-ping
   count. **Only staff see these numbers.** Keep or lift after review.
4. For a victim who needs help, follow `docs/runbooks/incident.md` and the victim help page. Do not tell the
   reporter or the reported person anything about positions or bands. We cannot say where anyone was: **no location
   history exists**.
5. Lawful requests about location: see `docs/runbooks/lawful-requests.md`; Radar data is out of scope by design.

## Lifting or creating restrictions

- **Review queue:** console → Safety → _Radar restrictions to review_ (moderator, admin): **Keep** or **Lift**.
- **All restrictions:** console → Safety → _Feature restrictions_ (admin): list, **Lift**.
- **Create:** `POST /v1/admin/restrictions` (admin only; moderators cannot create). Body
  `{ userId, feature: "radar", reason, expiresAt? }`. Audited; ends the person's session at once.
- A restricted person sees one generic message with a support contact; they are never told which rule applied.

## Monitoring (no request logs)

Radar routes write **no request log lines** (ADR 0070), so Grafana is the record. Dashboard **Vouch — Radar** (`infra/grafana/dashboards/radar.json`) shows request rate by route and status code, p95 latency (nearby and per route), 5xx share, 503 overload sheds on Radar routes (and all sheds by reason), sessions, waves, lists and pings, anomalies, the restriction review queue and Redis memory. Alerts (production only):

| Alert                                   | Fires when                                                   | First step                                                                           |
| --------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Radar nearby p95 above 800 ms           | p95 of `GET /v1/radar/nearby` over 800 ms for 10 min         | Check Redis memory and the shed panel; add an API instance; see the load notes below |
| Radar 5xx above 2%                      | more than 2% of Radar requests are 5xx for 10 min            | Look at Sentry (type and stack only), consider the kill switch                       |
| Radar restriction review queue above 10 | `vouch_radar_restrictions_review_pending` over 10 for 30 min | A moderator reviews Admin → Restrictions to review                                   |

The queue gauge is refreshed by the 5-minute safety tick.

## Redis memory alert

Alert `vouch_redis_memory_ratio` fires at 70% of the Key Value plan (256 MB starter = 179 MB). Radar keys are all
under `radar:*` and every key has a TTL or lives in a swept set.

1. `redis-cli info memory`, then `redis-cli --scan --pattern 'radar:*' | wc -l` and compare with the number of
   active sessions (`vouch_radar_sessions_total` minus ended). Measured cost: see the Phase 18 report (about
   1 KB per active student).
2. If Radar is the cause: lower `RADAR_SESSION_MAX_MINUTES` or turn Radar off (kill switch). Nothing is lost.
3. If it is not Radar (decks, taste), follow `docs/runbooks/recommendations.md`.

## The sweeper

Job `radar.sweep` runs every minute on the worker (queue `fast`) and removes expired members from the geo sets.
Expired sessions are already ignored at read time, so a failing sweeper does not show anyone who should be gone. It
does let sets grow.

- Symptom: `vouch_radar_swept_total` flat while sessions end; `ZCARD radar:exp:<cluster>` growing past the active count.
- Check the worker log for `radar.sweep` errors and the `fast` queue for stuck jobs. Restart the worker.
- Manual sweep (safe): `redis-cli --scan --pattern 'radar:exp:*'` then
  `redis-cli zremrangebyscore <key> -inf <now_ms>` and `redis-cli zrem radar:geo:<cluster> <members>`.
- Last resort: the kill-switch command above.

## Rotating the Radar secrets

Both secrets live only in the environment (Render), never in the database.

**`RADAR_ZONE_SECRET` (private zones).** Rotating it makes every stored private-zone hash stop matching, so people
would **appear at their private places** until they mark them again. Do it only for a suspected leak, and:

1. Turn `radar.v1` **off** first (kill switch).
2. Set the new `RADAR_ZONE_SECRET` and bump `RADAR_ZONE_KEY_ID` (1 → 2).
3. Turn `radar.v1` on again. Each person's settings now return `zonesNeedRefresh: true` and the app asks them to
   mark their places again. Old hashes are ignored (and can be deleted later).
4. Tell the owner: zones are unprotected until each person re-marks them. Consider keeping Radar off until a
   notice has been shown.

**`RADAR_ANGLE_SECRET` (card angles and the keyed position shift).** Rotating it changes every card's angle and
each person's shift (offset) in everyone's view at once. Nothing is stored that depends on it, so nothing breaks;
dots simply move once. No user action is needed. Rotate during low use. It does not weaken the privacy of past
sessions (there are none stored).

## Sanity checks after any Radar change

- `pnpm --filter @vouch/api test -- test/modules/radar` (integration, needs Docker).
- `pnpm --filter @vouch/web e2e e2e/radar.spec.js`.
- `pnpm --filter @vouch/mobile check:location` (foreground-only permission check).

## Load test results (Stage 6)

Run with `load/run-radar.sh 120 2000` (2,000 active students in one cluster, host processes, Postgres and Redis in docker, k6 in docker, all on one 4 vCPU box; API pinned to 1 CPU, worker to another). This is a harsher test than the real deployment for one reason (everyone shares one cluster and one box) and a gentler one for another (2,000, not 20,000).

| Route           | p50     | p95         | Target (800 ms)   |
| --------------- | ------- | ----------- | ----------------- |
| ping            | 236 ms  | **392 ms**  | met               |
| nearby (steady) | 18.5 ms | **788 ms**  | at the edge       |
| nearby (burst)  | 783 ms  | **1039 ms** | **missed**        |
| wave            | 24 ms   | **839 ms**  | missed (narrowly) |

- During the burst the API answered some calls with `503 TEMPORARILY_UNAVAILABLE` (overload shedding, 5.7% of requests): this is the designed behaviour, not a failure.
- The API process was about 85% idle in the CPU profile, so the tail is queueing on the shared box (Postgres, Redis, worker and k6 compete for 4 vCPUs), not application CPU. No hot spot above 1% was found.
- Not measured: a true 20,000-student run (one box cannot host it honestly). Extrapolation, not measurement: Redis radar keys cost about 4.4 KB per active student here, so 20,000 active is about 90 MB (the `radar:near` snapshot is 3.3 KB of that, not the 0.9 KB planned, because every viewer sees up to the full crowd in one cluster). The memory alert fires at 70% (179 MB), so radar alone would use about half of it. Treat this as an estimate and watch `vouch_redis_memory_ratio` in the beta.
- If production p95 for nearby exceeds 800 ms: first add an API instance (the routes are stateless), then shorten the `radar:near` snapshot or cap the cards per viewer.
