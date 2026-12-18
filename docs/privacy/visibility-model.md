# Visibility model

Who can see whom on Vouch, in one place (Phase 27, ADR 0131). The rules are code in
`packages/domain/src/visibility.js` (`decideVisibility`, `profileView`, `eventVisible` and the
primitives). The SQL that filters large sets applies the same rules; two tests keep them equal:

- `apps/api/test/modules/phase27/visibility-matrix.test.js` — every combination of the facts
  each surface reads (about 274,000 rows), the behaviour before the shared policy pinned by a
  hash per surface;
- `apps/api/test/modules/phase27/visibility-equivalence.integration.test.js` — real Postgres:
  a seeded viewer and 24 students each changed one way (blocked either way, banned, ban expired
  or lifted, pending profile, banned / pending-review / deleted account, every swipe direction,
  preferences, college, cluster, dealbreakers), under three viewer settings; the deck build, the
  deck read check and Radar/Search eligibility must each equal the policy for every target.

## Rules everyone gets (cannot be turned off)

On every list surface (deck, Radar, Search), a person is never shown when:

1. it is the viewer themself;
2. the viewer is not active — account not active, or profile pending or hidden. The deck and
   Search answer "complete your profile"; Radar shows nobody;
3. the person is not active — pending or hidden profile, account pending review, banned or
   deleted;
4. either of the two blocked the other;
5. the person has an active ban (an expired or lifted ban no longer hides them);
6. they are in another campus cluster (the deck uses the cluster you are visiting).

Discovery surfaces (deck, Radar, Search) also require **mutual preferences**: each person's
gender is in the other's "interested in", and each one's age is in the other's range; and
**dealbreakers** in both directions (looking for, smoking, diet, relationship style — compared by
group). Someone you already swiped on is not shown again on the deck (Radar and Search exempt your
matches; Search also exempts people you swiped, so "Liked" still appears). Someone who passed on
you is never shown to you on Radar or Search.

Profiles (`profileView`): yourself is full; inactive, banned or blocked is nothing; a public
profile is full; a private (or not yet chosen) profile is full to an active match and a preview
to everyone else.

Events (`eventVisible`): hosts see their own; approved attendees see it while live, ended or
cancelled; everyone else needs a live or ended event, an open tier, the same college for a
"my college" event, a woman viewer for a women-only event, and no block or ban with the host.
Attendee lists show cards through the profile rule above, so blocked, banned and inactive people
drop out and private profiles show as previews.

## The six settings a student controls

| #   | Setting                             | Where                                               | Values (default)                                                    | Effect                                                                                                                                                                                                                        |
| --- | ----------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | College filter — who I want to see  | Settings → Discovery                                | `all_colleges` / `my_college`                                       | With `my_college` your deck shows only your college, **in your home cluster only** (when visiting, you see the visited campus). Radar and Search use your home rules.                                                         |
| 2   | College visibility — who may see me | Settings → Discovery                                | `all_colleges` / `my_college`                                       | With `my_college` only your college sees you, on every surface. It also locks your own view to your college (D14: you cannot see people who cannot see you).                                                                  |
| 3   | Visiting another campus             | Settings → Discovery (flag `discovery.clusters.v1`) | home / a nearby cluster                                             | The deck uses the visited cluster. Radar and Search stay in your home cluster.                                                                                                                                                |
| 4   | Profile privacy                     | Settings → Privacy (flag `profile.privacy.v1`)      | public / private (+ fields to show); not chosen = private           | Private: full profile to matches only, a preview (first name, cover photo, the fields you chose) to others. Never changes _whether_ you appear, only how much is shown.                                                       |
| 5   | Search discoverability              | Settings → Search                                   | `nobody` / `my_college` / `all_colleges`; not chosen = not findable | Opt-in. `my_college`: classmates can find you by name. `all_colleges`: other colleges of your cluster too, while cross-college search is on (`search.cross_college`). Every other rule above still applies to search results. |
| 6   | Radar visibility                    | Radar → settings                                    | `off` / `matches_only` / `all_students`                             | Both sides must allow it: you appear to someone only if your setting allows them, and you see them only if theirs allows you (`matches_only` = active matches). Radar is also hidden in private places and while frozen.      |

Related but not settings of visibility: "Hide me" on an event (other attendees, not the host,
stop seeing you in its list); turning personalisation off (changes ranking, never who appears).

## Where each rule is enforced

| Surface       | Enforcement                                                                                       | Policy surface |
| ------------- | ------------------------------------------------------------------------------------------------- | -------------- |
| Deck build    | candidate SQL (`discovery/adapters/pg/candidate-source.js` `candidates`) + candidate filter steps | `deck`         |
| Deck serve    | one-statement read check (`readCheck`)                                                            | `deck_read`    |
| Cold deck     | cluster pool + JS filters, then the read check                                                    | `cold_deck`    |
| Radar         | live-session state, `radarAllows` both sides, then discovery `eligibleAmong`                      | `radar`        |
| Search        | candidate SQL (discoverability) + `searchDiscoverable` again in JS + `eligibleAmong`              | `search`       |
| Profile cards | `profiles` `access.viewsFor` SQL facts + `profileView`                                            | `profileView`  |
| Events        | `canSee` facts + `eventVisible`; list SQL mirrors it                                              | `eventVisible` |

Serve-time checks always run on the primary database: a read replica can make a deck less fresh,
never show someone blocked or banned (`docs/ops/scaling-plan.md`).

## Known differences between surfaces (kept as they are)

- The deck's read check and the cold deck do not re-check dealbreakers (the cold deck is replaced
  by a full build within seconds; a settings change rebuilds the deck).
- Events do not apply preferences, dealbreakers or the college filter/visibility; only the event's
  own audience and the host block/ban rule.
- A host's request list still lists a blocked requester, without a card.
