# ADR 0113: Home cluster vs. discovery cluster, two-way visiting (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Context

Every profile had one `cluster_id`, copied from the verified college at creation. Students wanted
to discover people in another city (for example during an internship) without changing who they are.

## Decision

- `profiles.profiles.cluster_id` stays the **home cluster**: tied to the verified college, never
  user-editable. Admin moves of a college to another cluster are synced to its students by a job
  (D15, `profiles.syncCollegeCluster`), which emits `profile.updated.v1` so decks rebuild and clears
  a discovery cluster that now equals the new home.
- New nullable `discovery_cluster_id` (FK `platform.campus_clusters`, NULL = home). The **effective
  cluster** is `COALESCE(discovery_cluster_id, cluster_id)`.
- **Two-way visiting (D1):** a candidate is _present in_ cluster K when `cluster_id = K OR
discovery_cluster_id = K`. A viewer in effective cluster K sees everyone present in K, so a
  visitor is visible both at home and where they visit. All hard filters still apply.
- Cards of a visitor (`candidate.cluster_id <> K`) carry `visiting: { collegeShortName }` and render
  "Visiting from <college>". The college short name is already public on preview cards.
- Selectable clusters (D4): home always; others only with at least `DISCOVERY_CLUSTER_MIN_ACTIVE`
  active home profiles (default 30). A selected cluster whose activity later drops stays
  selectable for that user and is flagged `lowActivity` ("Few people here yet"). Counts are never
  returned. A selected cluster that disappears resets to home with a notice.
- Switches are rate limited (`DISCOVERY_CLUSTER_SWITCH_PER_DAY`, default 10) with a generic error.
- Radar and Search keep their home-cluster logic (D10). Reasons `same_campus` only when the two
  share a home cluster; exposure and fairness are attributed to the viewer's effective cluster.
- Behind `discovery.clusters.v1` (off). With the flag off nobody can set a discovery cluster, and
  the presence rule is equivalent to the old `cluster_id = K`.

## Consequences

Candidate SQL uses `cluster_id = K OR discovery_cluster_id = K`; a partial index on
`(discovery_cluster_id, gender, last_active_at)` serves the second branch while the existing
`profiles_candidates` index keeps serving the first.
