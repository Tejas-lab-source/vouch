# face-liveness (Expo module)

Wraps AWS Amplify's Face Liveness detector for iOS (Swift, SwiftUI) and Android (Kotlin,
Jetpack Compose) so the app can run "a short live face check" (Phase 15A, ADR 0032). There is
no official React Native SDK, so this module presents the native view full-screen and resolves
when the check finishes.

- **Pinned versions** (owner-approved; update them together, AWS can block old SDKs):
  - iOS: `amplify-ui-swift-liveness` **1.6.0** (6 Nov 2026; Swift Package via `spm_dependency`
    in `ios/FaceLiveness.podspec`)
  - Android: `com.amplifyframework.ui:liveness` **1.13.0** (23 Oct 2026; `android/build.gradle`)
- **Credentials:** the API's 15-minute STS credentials (allowed only to stream one check) are
  passed in; there is no Cognito and no long-lived key on the device.
- **Needs an EAS development build**, not Expo Go. CI checks that it builds (`eas build`,
  job "Mobile native build (EAS)"), which runs only when the owner has set the `EXPO_ACCESS_TOKEN` GitHub secret.
- **If the module is missing or fails**, the app offers "Finish your face check on the web"
  (a single-use 15-minute link): sign-up is never blocked by this module
  (`src/features/face-check/FaceCheck.jsx`).
