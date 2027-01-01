# Server awake: free plan hours, the evening pinger, and launch week

Phase 33, Stage 7. For the free start in [free-start.md](free-start.md): one Render free web
service (`ROLE=all`: API, sockets and jobs in one process) and a Neon free database. Prices and
limits change; check [neon.com/pricing](https://neon.com/pricing) and
[render.com/pricing](https://render.com/pricing) before you rely on the numbers here.

## What costs hours

| Service      | Free allowance                                                            | What uses it                                                                                                 |
| ------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Render (web) | 750 instance-hours a month for the whole workspace                        | Every hour the service is awake. It sleeps after ~15 min without HTTP requests; the next visit waits ~1 min. |
| Neon         | 100 CU-hours a month per project; sleeps after 5 min idle (fixed on Free) | Every hour the database is awake, times its size (0.25 CU minimum, so 100 CU-hours = 400 hours at 0.25 CU).  |

While the Render service is awake, the safety timer (`safety.sla-tick`, every 5 minutes: report
deadlines and automatic disables of intimate-image reports) reads the database, so **Neon is
awake whenever Render is awake**, plus about 5 minutes. That timer is never slowed down (safety
work must not wait), so the way to save Neon hours is to let Render sleep when nobody is using
the app. Do not keep it awake all day.

## The evening pinger (free)

Students mostly use the app in the evening. A free pinger keeps the server awake from
**5 PM to 1 AM IST** only, so nobody waits a minute for a cold start then. Outside that window the
first visitor wakes it (about a minute's wait) and it sleeps again 15 minutes after the last
request.

1. Create a free account at a cron/uptime service that supports a cron schedule with a time zone
   (for example cron-job.org). Do not use one that can only ping around the clock.
2. New job: URL `https://<your-api-host>/health`, method GET, no auth, no body.
   - Time zone: `Asia/Kolkata`.
   - Schedule (cron): `*/10 0,17-23 * * *` (every 10 minutes from 17:00 to 00:50 IST; the service
     then sleeps around 01:05).
   - Treat any status other than 200 as a failure; notifications by email to the owner only.
3. `/health` never touches the database and does not count as someone using the app (below),
   so the pings keep Render awake but let background work rest.

Do not ping `/ready`: it queries the database on every call.

## Expected hours a month

| Case                                      | Render awake | Neon awake | Neon CU-hours (0.25 CU) |
| ----------------------------------------- | ------------ | ---------- | ----------------------- |
| Pinger only (8 h × 31 days)               | ~250 h       | ~255 h     | ~64                     |
| + ~1 h a day of visits outside the window | ~285 h       | ~290 h     | ~73                     |
| Pinger around the clock (do not)          | 744 h        | 744 h      | 186 (over the limit)    |

Keep Neon's autoscaling at **0.25–0.5 CU** on the free plan (Neon console → Branch → Compute →
Edit). If the database is busy it can grow to 0.5 CU; at a fixed 0.25 CU the 100 CU-hours last
400 hours. Check the Neon console's usage page weekly. **At 80 CU-hours used, shorten the pinger
window** (for example 7 PM–12 AM). If the 100 CU-hours run out, Neon stops the database until
the next month and the app is down.

Render's 750 hours cover one always-awake service for a month (744 h), but they are shared by
every free service in the workspace (for example a free staging copy). With the pinger window
above, there is room for both.

Daily jobs (retention, metrics, at 03:00–04:40 UTC, 08:30–10:10 IST) run when the server is
awake at that time, otherwise once as soon as it next wakes. Nothing is lost, only later.

## Less database work when nobody is online (built in)

- **Quiet time** (`QUIET_AFTER_MINUTES`, default 10; 0 switches it off): after that many minutes
  without any API request or open socket, the worker stops its database-pressure probe (a
  `SELECT 1` every 250 ms while someone is using the app) and skips scheduled jobs that nobody
  waits for. It is shared through one Redis key, so every process agrees. If Redis cannot be
  read, the app counts as in use and nothing is skipped.
- **Features that are off** skip their scheduled runs (no queries) until they are switched on.
- Metric: `vouch_scheduled_job_skipped_total{job, reason}` (`quiet` or `feature_off`).

| Scheduled job               | Every  | Skipped while feature off | Skipped in quiet time                     |
| --------------------------- | ------ | ------------------------- | ----------------------------------------- |
| `discovery.taste-snapshot`  | 5 min  | `recs.learning`           | yes                                       |
| `profiles.collegeClusters`  | 10 min | `discovery.clusters.v1`   | yes                                       |
| `search.tick` (gauges)      | 10 min | `search.v1`               | yes                                       |
| `chat.games-sweep`          | 5 min  | no (old games still end)  | yes                                       |
| `chat.game-nudges`          | 1 h    | `chat.games.nudges`       | no                                        |
| `safety.face-template-tick` | 1 min  | no                        | only while face sign-up is off everywhere |

Never skipped or slowed: the outbox relay (every event within 2 s; woken at once by Postgres
LISTEN), message delivery, notifications, `safety.sla-tick`, `media.review-alert`,
`profiles.privacyTick`, `events.tick`, `gossip.tick`, the radar sweep (Redis only), pass
batching (Redis only) and every daily retention job.

## Cheapest paid setup for launch week

For the week the college opens, keep the server awake all day and stop cold starts:

| Part       | Choice                                                                   | Approximate cost                                                  |
| ---------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| API + jobs | Render **Starter** web service, same image, `ROLE=all` (no sleep)        | about $7 a month, billed by the second                            |
| Database   | Neon **Launch** (usage based, no monthly minimum), autoscaling 0.25–1 CU | $0.106 per CU-hour: a week at 0.25–1 CU ≈ 42–168 CU-hours ≈ $5–18 |
| Redis      | Keep Render free Key Value (25 MB, not persisted)                        | $0                                                                |
| Pinger     | Pause it (not needed on Starter)                                         | $0                                                                |

About **$12–25 for the launch week** (less if you switch back soon after). Upgrading is a plan
change on the same services: the URL, data and secrets stay. Afterwards, go back to the free plans
and resume the pinger. The free Key Value loses queued jobs on a restart; events stay safe in the
Postgres outbox and are sent again, and only buffered passes (accepted in Phase 8) can be lost. If
you want queued jobs to survive restarts too, a Render Starter Key Value adds about $10 a month.

These are owner decisions and purchases; nothing in the code buys or changes a plan.
