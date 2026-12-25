# ADR 0133: Radar 2.0 — background location on the phone

Status: accepted — owner approved (Phase 29 Start Plan, D8, D10, 2026-12-25). Reverses the
Phase 18 rule "foreground location only".

## Decision

- **Expo Location + Expo TaskManager** (`expo-task-manager` 58.0.16, pinned). The task is
  defined once, at module scope, in `apps/mobile/src/app/radar-task.js`, imported first by the
  root layout so it exists when the OS starts the app in the background.
- **Updates:** Android `timeInterval` 60 s and `distanceInterval` 25 m with a foreground
  service and a visible notification "Radar is on" with a Turn off action (D8; without it
  Android delivers a few positions per hour). iOS: "Always" permission, `UIBackgroundModes`
  location, `pausesUpdatesAutomatically: false`, the blue background indicator shown. Delivery
  is decided by the OS; no exact interval is promised.
- **Permissions in two steps:** "while using" first, then "always" with our own explanation
  screen. Without "always", Radar works only while the app is open, and the screen says so.
- **One session, no new authentication.** The background task uses the same module-level
  services (one `createSession`, one refresh in flight) as the app; the refresh token stays in
  `expo-secure-store`, the access token in memory. `REFRESH_TOKEN_INVALID`, a sign-out or
  `RADAR_NOT_ACTIVE` stop the task. A send is skipped while another is in flight.
- **Nothing kept on the phone:** positions go straight to the API, are never stored, logged or
  put in analytics or breadcrumbs.
- **Web (D10):** no background location; web Radar sends positions only while the tab is open,
  and presence then expires by its TTL.
- **CI guard:** `scripts/check-location-permissions.js` now requires exactly the intended
  background settings (and still forbids them anywhere else).

## Consequences

- Needs a development or production build; Expo Go cannot run it.
- Store review: Google Play's background-location declaration (with a video) and App Store
  review notes are owner tasks.
- Android force-stop stops all updates until the app is opened again; iOS may still suspend
  updates. Presence then simply expires.

## Implementation note (29B)

expo-location 58 builds the Android foreground-service notification itself and offers no action
buttons, so the notification has no "Turn off" button. Tapping it opens Vouch, where Radar's
switch turns it off in one tap; the text says so ("Open Vouch to turn it off"). A real button
would need a native module or a second notification library; that is outside the approved stack
and is left for a later decision.
