# Vouch Radar — privacy notice section (DRAFT)

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed by Phase 18, so no existing user is asked to accept
> this text. The in-app Radar consent text is versioned separately (`RADAR_CONSENT_VERSION` =
> `2026-12-radar-draft-1`). Radar stays switched off in production (`radar.v1` off, `RADAR_ENABLED=false`) until the
> owner confirms that a lawyer has reviewed this section and the consent text. Items in **[square brackets]** are for
> the lawyer to decide or confirm.

## 1. What Vouch Radar is

Radar is an optional feature for verified students. If you turn it on, you can see other verified students who are
near you right now and who have also turned it on, and they can see you. Radar only ever shows people in three
rings (**Very close**, **Nearby**, **Around**). It never shows a map, an exact distance, a number of people, or a
direction.

Radar is **off** until you agree. It needs your separate consent. You can say no and keep using the rest of Vouch.

## 2. What we collect and why

| Data                                                            | Why                                            | What we keep                                                                                                                                                                              |
| --------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your device's position, while Radar is open and a session is on | To work out which ring other students are in   | **Not kept.** The server rounds it to a grid square of about 150 m, moves it by a secret amount, and discards the exact position at once. We never store, log or send the exact position. |
| The grid square you are in (its centre)                         | To find students near you                      | In short-lived memory only, until your session ends (at most 120 minutes) plus up to one minute for cleanup. Then it is deleted.                                                          |
| Your Radar choice (who can see you)                             | To follow your choice                          | Until you withdraw consent or delete your account                                                                                                                                         |
| Private places you mark                                         | To never show you there                        | Only scrambled codes (keyed hashes) of the grid squares, no address, no coordinates, no name; until you remove them, withdraw consent or delete your account                              |
| Waves you send                                                  | To let two people who wave at each other match | Like a normal like (see the main notice). A wave is never announced to the other person unless they wave back                                                                             |
| Reports about Radar behaviour                                   | To keep students safe                          | The report and its reason. A report never contains a position. **[confirm retention with the main notice]**                                                                               |
| Safety restrictions                                             | To stop misuse                                 | The restriction, its reason and who lifted it, for 1 year after it is lifted **[confirm]**                                                                                                |

We do **not** keep a history of where you have been. Radar has no "recently nearby" list, no trail, and no map.

## 3. Foreground only

Radar asks your phone or browser for your location only while the Radar screen is open and a session is on. The
mobile app never asks for "always" or background location. If the app goes to the background or you switch tabs,
Radar stops sending your position.

## 4. Who can see you, and what they see

You choose, with no default: **Only my matches** or **All students** (verified students who allow it and who fit
your and their preferences). Another student sees your name, age, photos and what you chose to show on your card,
plus a ring and "Active recently". They do not see where you are, and they are never told that you have not
chosen to be shown, are in a private place, or have stopped. If Radar is on but you are not shown (for example you
are in a private place), you see one general message and no reason.

## 5. Sessions, hiding and ending

A session lasts 60 minutes by default (you can choose up to 120). It ends by itself, when you tap **Stop**, or when
you tap **Hide me now** (which removes you at once). Withdrawing Radar consent ends the session and deletes your
Radar choice and private places.

## 6. Safety, limits and restrictions

We limit how often positions and waves are accepted, how fast a position may change, and how many different places
may be reported in an hour and a day, to stop people using Radar to track someone. If we see misuse, or several
students report the same person for Radar behaviour, we may restrict that person's use of Radar and ask a moderator
to review it. This does not remove their profile. **[lawyer: confirm automated restriction with human review meets
the notice and appeal requirements]**

## 7. Sharing and legal requests

We do not sell location data and do not share it with advertisers. Because we do not keep exact positions or a
location history, we cannot tell anyone where a person was. Live Radar data is excluded from the lawful-request
export scope **[lawyer: confirm]**.

## 8. Your rights

You can withdraw your Radar consent at any time in Settings → Radar (this deletes your Radar choice and private
places and ends your session), download the Radar data we hold (your choice, the consent record, and the number of
private places) and delete your account. Contact the grievance officer in the main notice for any request.
**[lawyer: align with the DPDP Act rights, the grievance process and the age (18+) rule in the main notice]**

## 9. Open points for the lawyer

1. Is precision of about 150 m plus a secret shift, held for the length of a session, acceptable with explicit consent?
2. Wording of the consent screen (`radar.consent.*`, `radar.intro.*` in `packages/i18n`) and whether the consent
   should be granular (visibility choice vs location).
3. Whether Radar needs a data-protection impact assessment, and any notification duty for location data.
4. Retention of safety restrictions and Radar reports; wording on automated restriction with human review.
5. Whether `PRIVACY_NOTICE_VERSION` must be bumped before launch (it will force every user to accept again). Bump `PRIVACY_NOTICE_VERSION` only if the lawyer says a global re-acceptance is needed; otherwise rely on the separate Radar consent (bump `RADAR_CONSENT_VERSION` if the Radar text changes).
