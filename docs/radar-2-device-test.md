# Radar 2.0: device test (Phase 29, after stage 29B)

Background location can only be verified on real phones. Use an **EAS development build**:
Expo Go cannot run background location tasks.

## Build

```bash
pnpm --filter @vouch/mobile exec eas build --profile development --platform android
```

```bash
pnpm --filter @vouch/mobile exec eas build --profile development --platform ios
```

Point the build at an API that has this branch deployed with `RADAR_ENABLED=true` and the flag
`radar.v1` on for the test accounts (it stays off in production until legal review, D9).

## What to check (two phones, A and B, both signed in, both with Radar set up)

1. **Turn on.** On A, open Radar and tap Start. A short explanation appears, then the OS asks for
   location "all the time" (Android: "Allow all the time" is on the settings page the OS opens;
   iOS may first offer "While using", then ask for "Always" later).
   - Android: a "Radar is on" notification appears and stays.
   - iOS: the blue location indicator shows while Vouch uses location in the background.
2. **Seen while open.** On B, A appears in Radar within about a minute.
3. **Seen while closed.** On A, go to the home screen, then swipe Vouch away. Wait 3 to 5 minutes,
   walking a little. On B, A is still listed (it may say "recently" instead of "now").
4. **Sitting still.** Leave A on a desk, closed, for 10 minutes. A should stay listed on B.
   (iOS may slow updates for a stationary phone; note what you see.)
5. **Turn off.** Open Vouch on A and tap Stop. On B, A disappears at the next refresh
   (at most a minute). On Android the notification goes away.
6. **Turn off elsewhere.** Turn Radar on again on A, close the app, then turn it off from the web
   app with the same account. Within about a minute A's background task should stop (Android:
   notification gone) because the server answers "not active".
7. **Only while open.** Turn Radar on and pick "Only while open" in the explanation. Radar works
   while Vouch is open; after closing it, A drops off B within 15 minutes.
8. **Sign out.** With Radar on, sign out on A. The notification goes away.
9. **Battery.** Note the battery use for Vouch after an hour with Radar on.

Please report, per phone (model and OS version): which steps passed, and anything unexpected.
Never share screenshots that show real locations.

## Known limits

- The Android notification has no Turn off button (expo-location does not offer one; ADR 0133).
  Tapping it opens Vouch.
- Radar switches itself off after 12 hours (D3); turning it on again renews it.
- If the OS stops the app (low battery, force stop, iOS after a reboot until Vouch is opened once),
  updates stop and the person drops off within 15 minutes. That is expected and private by design.
