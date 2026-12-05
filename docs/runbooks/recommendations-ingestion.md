# Runbook — interaction tracking (Phase 16)

What the apps and the server record about deck use (ADRs 0054 to 0057), how to switch it off,
and what to look at when it misbehaves. Nothing here changes who anyone is shown.

## The switch

One runtime flag, **`recs.tracking`**. No redeploy; it takes effect within 30 s (the flag
cache).

| Environment       | `RECS_TRACKING_ENABLED` (render.yaml) | With no stored `recs.tracking` flag |
| ----------------- | ------------------------------------- | ----------------------------------- |
| Development, test | `true` (default)                      | On                                  |
| Staging           | `true`                                | On                                  |
| Production        | `false` (owner decision D5)           | Off                                 |

Once a flag is stored it decides. **Off**: the consumers still take events (the queues never
fill) but write nothing, `POST /v1/discovery/signals` answers `{ "accepted": 0 }`, and the apps
stop sending (they read `GET /v1/config` → `flags["recs.tracking"]`; missing counts as off).

**To turn it on in production** (only after the privacy notice `2026-12-draft-4` has been
reviewed by a lawyer): Admin console → Flags → `recs.tracking` → enabled (no rules), or

```sql
INSERT INTO platform.feature_flags (key, enabled) VALUES ('recs.tracking', true)
ON CONFLICT (key) DO UPDATE SET enabled = true, updated_at = now();
```

**To stop it at once**: set `enabled` to false the same way. Rows already written stay until
their retention ends (impressions 60 days, the rest 180). To erase them early, ask the
engineer to truncate the partitions; nothing else reads them.

## What to watch

Grafana → "Vouch — recommendations ingestion":

- _Interaction rows written per second, by kind_ — should follow deck traffic; a flat line with
  traffic means the switch is off or the consumer is stuck.
- _Consumer lag_ — seconds behind the newest handled event; alert-worthy above a few minutes.
- _Events waiting for discovery_ and its dead letters — the standard queue alerts apply.
- _Client signals dropped, by reason_ — `not_served` and `duplicate` are normal in small
  numbers; a large `not_served` share means a client bug or abuse.
- _Partition size and rows_ — one monthly partition grows for a month, then is dropped when it
  is 180 days past its end. If the sizes stop updating, the daily job has not run.

## The daily job

`discovery.interactionsMaintenance` (03:41 UTC): makes the next two months of partitions,
copies rows of people under a legal hold out of months about to be dropped, drops months older
than 180 days, trims impressions older than 60 days in batches, and removes held copies after
a hold has ended. Writes need a partition for the current and previous month at all times; the
migration creates last month to two months ahead, so the job can be down for about a month
before a write would fail. To run it by hand, an engineer enqueues `discovery.interactionsMaintenance`
(empty payload) on the `bulk` queue.

## Erasure and requests

- Deleting an account deletes every row about the person (as actor or target) — a
  `deletion_tasks` row for module `discovery` shows it finished.
- A person's data export lists their own rows; a lawful `activity` package carries counts by
  kind only.
- Nobody on staff can read the rows: there is no panel for them.
