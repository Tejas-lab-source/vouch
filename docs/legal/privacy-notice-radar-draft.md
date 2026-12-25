# Vouch Radar — privacy notice section (DRAFT)

> **DRAFT — pending lawyer review. Not final. Not in force.**
> `PRIVACY_NOTICE_VERSION` is deliberately **not** changed, so no existing user is asked to accept this text. The
> in-app Radar consent text is versioned separately: Phase 29 (Radar 2.0, ADR 0137) changed it to
> `RADAR_CONSENT_VERSION` = `2026-12-radar-draft-2`, so everyone who agreed to the earlier text
> (`2026-12-radar-draft-1`) is asked again before Radar works for them. Radar stays switched off in production
> (`radar.v1` off, `RADAR_ENABLED=false`) until the owner confirms that a lawyer has reviewed this section and the
> consent text. Items in **[square brackets]** are for the lawyer to decide or confirm.

## 1. What Vouch Radar is

Radar is an optional feature for verified students. If you turn it on, verified students around you who also use
Radar can find you, and you can search for them. Other students only ever see you in one of three rough distance
bands (**Very close**, **Nearby**, **Around**). They never see where you are, an exact distance, or a direction.

Radar also has a **campus activity map**. It shows only how busy some public places on your campus are (for
example "Library: Busy"). Those places are named by Vouch staff. The map never shows a person, never shows you,
and never shows a number of people.

Radar is **off** until you agree. It needs your separate consent. You can say no and keep using the rest of Vouch.

## 2. What we collect and why

| Data                                                 | Why                                                     | What we keep                                                                                                                                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your device's position, about once a minute while on | To work out which band other students are in            | **Not kept.** The server rounds it to an area of about 150 m, moves it by a secret amount, and discards the exact position at once. We never store, log or send the exact position, and it is never used for analytics.                              |
| The rounded area you are in                          | To find students around you                             | In short-lived memory only, for at most 15 minutes after your device last sent a position. Then it is deleted. No history.                                                                                                                           |
| That Radar is on, and until when                     | To keep Radar on for up to 12 hours, then switch it off | Until Radar is off. Deleted when you withdraw consent or delete your account                                                                                                                                                                         |
| Your Radar choice (who can find you)                 | To follow your choice                                   | Until you withdraw consent or delete your account                                                                                                                                                                                                    |
| Private places you mark                              | To never show you there                                 | Only scrambled codes (keyed hashes) of the areas, no address, no coordinates, no name; until you remove them, withdraw consent or delete your account                                                                                                |
| Who was shown to you in your last search             | So you can only Like or Pass people you were shown      | In short-lived memory only, for at most 15 minutes                                                                                                                                                                                                   |
| Your Likes from Radar                                | To make a match when both of you like each other        | Like a normal like (see the main notice). It is shown to the other person only in their "Liked you on Radar" list, never with a time or a place. They may get a general notification ("Someone liked you on Vouch") with no name in it **[confirm]** |
| Your Passes from Radar                               | So the same person is not shown to you again soon       | 180 days, then deleted                                                                                                                                                                                                                               |
| How many Radar users are in each named campus area   | To show "Busy" or "Very busy" on the campus map         | Not stored as a number anyone can see. A level is shown only when at least 5 people are there; it is recomputed every 5 minutes and kept in memory only                                                                                              |
| Reports about Radar behaviour                        | To keep students safe                                   | The report and its reason. A report never contains a position. **[confirm retention with the main notice]**                                                                                                                                          |
| Safety restrictions                                  | To stop misuse                                          | The restriction, its reason and who lifted it, for 1 year after it is lifted **[confirm]**                                                                                                                                                           |

We do **not** keep a history of where you have been. Radar has no trail and no "where you were" list.

## 3. When your position is sent

- **Phone app.** While Radar is on, the app sends your position about once a minute. If you allow location "all
  the time", it keeps doing so while Vouch is closed, until Radar switches itself off after 12 hours or you turn it
  off. On Android a notification stays visible while this happens. If you allow location only while the app is
  open, Radar works only while Vouch is open.
- **Web.** Radar works only while the Radar tab is open. Close it and you stop being found shortly after (at most
  15 minutes).
- **Searching is separate.** Tapping **Start Searching** shows who is around you now. It uses the position your
  device last sent; it never asks for a new one, and you cannot search while hidden.

## 4. Who can find you, and what they see

You choose, with no default: **Only my matches** or **All students** (verified students who allow it and who fit
your and their preferences). Another student sees your name, age, photos and what you chose to show on your card,
plus a band and "Active now" or "Active recently". They do not see where you are, and they are never told that you
have not chosen to be shown, are in a private place, or have stopped. If Radar is on but you are not shown (for
example you are in a private place), you see one general message and no reason.

## 5. Turning Radar off

Radar switches itself off after 12 hours. You can turn it off at any time with the switch on the Radar screen;
your live position is then deleted at once. Withdrawing Radar consent (Settings → Radar) also turns Radar off and
deletes your Radar choice and private places.

## 6. Safety, limits and restrictions

We limit how often positions, searches, Likes and Passes are accepted, how fast a position may change, and how many
different places you may search from in an hour and a day, to stop people using Radar to track someone. If we see
misuse, or several students report the same person for Radar behaviour, we may restrict that person's use of Radar
and ask a moderator to review it. This does not remove their profile. **[lawyer: confirm automated restriction with
human review meets the notice and appeal requirements]**

## 7. Sharing and legal requests

We do not sell location data and do not share it with advertisers. Because we do not keep exact positions or a
location history, we cannot tell anyone where a person was. Live Radar data is excluded from the lawful-request
export scope **[lawyer: confirm]**.

## 8. Your rights

You can withdraw your Radar consent at any time in Settings → Radar (this turns Radar off and deletes your Radar
choice and private places), download the Radar data we hold (your choice, the consent record, and the number of
private places) and delete your account. Contact the grievance officer in the main notice for any request.
**[lawyer: align with the DPDP Act rights, the grievance process and the age (18+) rule in the main notice]**

## 9. Open points for the lawyer

1. Is a rounded position (about 150 m plus a secret shift), sent about once a minute for up to 12 hours including
   while the app is closed, acceptable with explicit consent?
2. Wording of the consent screen (`radar.intro.*`, `radar.consent.*` in `packages/i18n`, English and Hindi) and
   whether the consent should be granular (visibility choice, background location, the campus map).
3. Whether the campus activity map (levels only, at least 5 people, staff-named public places) needs any further
   notice.
4. Whether Radar needs a data-protection impact assessment, and any notification duty for location data.
5. Retention of Radar Passes (180 days), safety restrictions and Radar reports; wording on automated restriction
   with human review.
6. Whether `PRIVACY_NOTICE_VERSION` must be bumped before launch (it will force every user to accept again). Bump
   it only if the lawyer says a global re-acceptance is needed; otherwise rely on the separate Radar consent (bump
   `RADAR_CONSENT_VERSION` again if the Radar text changes).
