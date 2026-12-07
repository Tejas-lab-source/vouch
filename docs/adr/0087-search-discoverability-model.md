# ADR 0087: Search discoverability model (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

Search is **opt-in for the person being found**. A new per-user setting `search.settings.discoverability` is `nobody | my_college | all_colleges`.

- **No default.** The column is NULL until chosen, and NULL is treated as `nobody` (the safer reading). New users must choose in onboarding (a required `search` step, no preselection) when `search.v1` is on. Existing users are migrated by _not having a row_: they are `nobody` and see a one-time in-app prompt (snoozable for 7 days, like the Phase 20 prompt).
- `my_college` = only searchers of the same college. `all_colleges` = any college, **and only while `search.cross_college` is ON**. With `search.cross_college` OFF an `all_colleges` person behaves as `my_college`.
- Changes take effect at once: the setting is read by the search query itself, never from a cache. Each change emits `search.discoverability_changed.v1` (user id and the new value only).
- The flag gates choosing and searching, not enforcement: with `search.v1` OFF nobody can search, so nobody can be found, whatever their setting.

Consequences: until people choose, search finds nobody. That is intended (opt-in), and the beta runbook says so.

## As built (Phase 21 completion)

- `search.settings` holds `discoverability` (NULL until chosen; NULL reads as `nobody`), `chosen_at` and `prompt_snoozed_until`. Existing people have no row. `GET /v1/me/search-settings` returns `enabled`, `discoverability`, `promptDue` (existing people who have not chosen and are not snoozed) and `crossCollegeAvailable`.
- **The onboarding choice is enforced by the clients, not the server.** It sits on the last onboarding screen (next to the Phase 20 choice, so the step count is unchanged); the Finish button stays disabled until a radio is chosen, nothing preselected (web, mobile, and the e2e helper). The profiles module is not made to depend on search, so a client that skips the choice still finishes onboarding; such a person is `nobody`, which is the safe reading. The first visit to the Search tab shows the same choice before anything else, and Settings → Privacy shows it with the one-time prompt ("Not now" snoozes it).
- Changing it emits `search.discoverability_changed.v1` and counts `vouch_search_discoverability_changes_total`; the search query reads the row itself, so the change is effective at once.
- The admin user panel shows the person's choice (`searchDiscoverability`), additive on `AdminUserView`.
