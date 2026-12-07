# ADR 0089: Search matches only on fields visible to the searcher (Phase 21)

Status: accepted — pending owner review (written under the Phase 21 single-run approval, 2026-12-07).

## Decision

A filter may match a target only on a field the searcher could see on that target's card. Otherwise a search for "CSE" would reveal the course of someone who hides it.

The search module reads `profiles.search_people_v`, a published view that already **masks** each searchable attribute: a public profile exposes its public fields; a private profile exposes only the fields the owner chose for the preview (`visible_fields`); everything else is NULL in the view, so SQL cannot filter on it. Name (first name only) and college are always visible. Age is always visible (it is on the preview). Graduation year is not on any card today; it is shown, and filterable, **only on public profiles, as a "Batch of 2027" label on the search result**. Private profiles never match a year filter (ADR 0094 note).

Active matches would see the full profile, but filters are applied to the masked view for everyone: more private, and one rule instead of two. A matched person is still found by name and college.

Only the **first name** is indexed and searched. Last names are never searched or shown by search. Tests cover every filterable field: a private target with the field hidden is not found by it, and is found when the field is visible.
