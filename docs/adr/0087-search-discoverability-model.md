# ADR 0087: Search discoverability model (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

Search is **opt-in for the person being found**. A new per-user setting `search.settings.discoverability` is `nobody | my_college | all_colleges`.

- **No default.** The column is NULL until chosen, and NULL is treated as `nobody` (the safer reading). New users must choose in onboarding (a required `search` step, no preselection) when `search.v1` is on. Existing users are migrated by _not having a row_: they are `nobody` and see a one-time in-app prompt (snoozable for 7 days, like the Phase 20 prompt).
- `my_college` = only searchers of the same college. `all_colleges` = any college, **and only while `search.cross_college` is ON**. With `search.cross_college` OFF an `all_colleges` person behaves as `my_college`.
- Changes take effect at once: the setting is read by the search query itself, never from a cache. Each change emits `search.discoverability_changed.v1` (user id and the new value only).
- The flag gates choosing and searching, not enforcement: with `search.v1` OFF nobody can search, so nobody can be found, whatever their setting.

Consequences: until people choose, search finds nobody. That is intended (opt-in), and the beta runbook says so.
