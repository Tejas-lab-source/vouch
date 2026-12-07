# ADR 0104: Event categories and risk tiers (Phase 23)

Status: accepted — pending owner review (written under the Phase 23 single-run approval, 2026-12-07).

## Decision

Categories are rows in `events.categories` (key, English and Hindi label, emoji, **tier**, active, order), seeded and editable by admins.

| Tier            | Categories                                                                                                                                                 | Flag                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `low`           | chai/coffee meetups, sports (badminton, cricket, gym buddies), movie nights, game nights, study groups and hackathon teams, club nights at licensed venues | `events.v1`                               |
| `private_venue` | house parties, farmhouse parties                                                                                                                           | `events.private_venues` (and `events.v1`) |
| `trip`          | day trips, weekend trips                                                                                                                                   | `events.trips` (and `events.v1`)          |

- The tier of an event is read from its category at creation and stored on the event; changing a category's tier later never lowers the tier of an existing event.
- A category in a tier whose flag is off is **not listed, cannot be created, and its events are not returned** by any list, feed, detail or join route (the detail answers `NOT_FOUND`). The check is in one function (`tierAvailable`) used by every read and write path.
- Private-venue categories force venue type PRIVATE; trips force a public meeting point area and the trip rules (an organiser for upfront payment). Low-risk categories may use either venue type, but PRIVATE low-risk venues still hide the address.
- Admins can add categories to a tier, never move a category into a lower tier than the seed (a category seeded high-risk stays high-risk): enforced by a check in the admin write.
