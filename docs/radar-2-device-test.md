# Radar 2.0: device test (Phase 29; written after 29B, updated for the final screens in 29G)

Background location can only be verified on real phones. Use an **EAS development build**:
Expo Go cannot run background location tasks.

## Build (EAS)

Profiles are in `apps/mobile/eas.json` (`development`, `development-simulator`, `preview`, `production`, `apk`).
A simulator build cannot test background location; use real phones. The background permission strings and the
Android foreground-service permission come from the app config and are checked by
`pnpm --filter @vouch/mobile check:location`; run it before every build.

```bash
pnpm --filter @vouch/mobile exec eas build --profile development --platform android
```

```bash
pnpm --filter @vouch/mobile exec eas build --profile development --platform ios
```

Point the build at an API that has this branch deployed with `RADAR_ENABLED=true` and the flag
`radar.v1` on for the test accounts (it stays off in production until legal review, D9).

## What to check (two phones, A and B, both signed in, both with Radar set up)

1. **Turn on.** On A, open Radar. First use: read the explanation (about once a minute, also while the app is
   closed; switches itself off after 12 hours; the map shows only named areas), choose who can find you, tick
   "I agree to Radar" and tap **Agree and turn on Radar**. Later: flip the **Radar** switch. The OS asks for
   location "all the time" (Android: "Allow all the time" is on the settings page the OS opens; iOS may first offer
   "While using", then ask for "Always" later).
   - Android: a "Radar is on" notification appears and stays.
   - iOS: the blue location indicator shows while Vouch uses location in the background.
   - The screen says "Students around you can find you." and "Switches off by itself in 12 h".
2. **Found while open.** On B, turn Radar on, tap **Start Searching**: A's card appears (a band such as
   "Very close", never a distance).
3. **Found while closed.** On A, go to the home screen, then swipe Vouch away. Wait 3 to 5 minutes, walking a
   little. On B, tap **Search again**: A is still found (it may say "Active recently" instead of "Active now").
4. **Sitting still.** Leave A on a desk, closed, for 10 minutes. B should still find A.
   (iOS may slow updates for a stationary phone; note what you see.)
5. **Like.** On B, tap **Like** on A's card. On A (app closed), a push "Someone liked you on Vouch" arrives with
   no name or place. Tapping it opens **Matches**, where B is under "Liked you on Radar".
6. **Match.** On A, open B's card from that list and tap **Like**. Both phones show the usual match screen once;
   "Send a message" opens the chat.
7. **Campus map.** If staff named areas for your campus, the map shows them as Quiet, Busy or Very busy, never a
   person or a number.
8. **Turn off.** Open Vouch on A and flip the switch off. "Radar is off. Your live position was deleted." On B,
   A is gone at the next search. On Android the notification goes away.
9. **Turn off elsewhere.** Turn Radar on again on A, close the app, then turn it off from the web app with the
   same account. Within about a minute A's background task should stop (Android: notification gone) because the
   server answers "not active".
10. **Only while open.** Turn Radar on and pick "Only while open" in the explanation. Radar works while Vouch is
    open; after closing it, A drops off within 15 minutes.
11. **Sign out.** With Radar on, sign out on A. The notification goes away.
12. **Battery.** Note the battery use for Vouch after an hour with Radar on.

Please report, per phone (model and OS version): which steps passed, and anything unexpected.
Never share screenshots that show real locations.

## Known limits

- The Android notification has no Turn off button (expo-location does not offer one; ADR 0133).
  Tapping it opens Vouch.
- Radar switches itself off after 12 hours (D3); turning it on again renews it.
- If the OS stops the app (low battery, force stop, iOS after a reboot until Vouch is opened once),
  updates stop and the person drops off within 15 minutes. That is expected and private by design.

## Store submissions (owner, before production)

- **Google Play:** the background location declaration in Play Console (App content → Location permissions):
  explain that Radar sends an approximate position about once a minute while the student has turned it on, also
  when the app is closed, so others nearby can find them; a short video of turning Radar on and the persistent
  notification is required. Radar must stay off in production (`radar.v1`) until this is approved.
- **App Store:** App Review notes for "Always" location: the same explanation, a test account with Radar allowed,
  and where the switch is. The purpose strings are in the app config.
- **Lawyer review** of `docs/legal/privacy-notice-radar-draft.md` (consent version `2026-12-radar-draft-2`)
  before turning Radar on for anyone outside the beta allowlist.
