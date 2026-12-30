# Feature 06 · Consents and the privacy notice

> New word? See the [glossary](../07-glossary.md). All pages: [guide index](../README.md).

## 1. What it does

Vouch records what each person agreed to, and when. At sign-up everyone accepts the privacy
notice. Some features need their own, separate "yes": the face check (**biometric**), anonymous
**Gossip**, and **Radar** (location). A person can withdraw each one later. When the privacy notice
changes, members are asked to accept the new version.

## 2. Status and flag

**Status: Working.** The current notice version is the env setting `PRIVACY_NOTICE_VERSION`
(code default `2026-12-draft-5`). The Gossip text version is `GOSSIP_CONSENT_VERSION`
(`packages/contracts/src/common/gossip.js`). No flag.

## 3. What the user sees

1. At sign-up: a tick box "I agree to the privacy notice (version …)" and a "Read the notice"
   button ([feature 01](01-sign-up-college-email.md)).
2. When the notice version changes: a dialog after sign-in (`NoticeConsentGate`) asks them to
   accept the new version.
3. Before the face check: a separate box "I agree to the live face check".
4. Before the first Gossip post or Radar use: the feature's own notice and an "I agree" button.
5. In Settings → Privacy they can withdraw biometric, Gossip or Radar consent.

## 4. Sequence diagram

```mermaid
sequenceDiagram
  autonumber
  actor U as Member
  participant W as Web (NoticeConsentGate)
  participant A as API identity
  participant P as Postgres
  participant O as Worker
  W->>A: GET /v1/me/consents/notice
  A-->>W: {current, accepted, needed: true}
  U->>W: Accept
  W->>A: POST /v1/me/consents/notice {noticeVersion}
  A->>P: insert identity.consents
  U->>W: Withdraw biometric consent
  W->>A: DELETE /v1/me/consents/biometric
  A->>P: withdraw purpose, maybe status pending_review, revoke sessions
  A->>O: user.biometric_withdrawn.v1
  O->>O: safety deletes face data, profiles hides
```

## 5. Full code flow

1. **Records:** every consent is a row in `identity.consents` with `notice_version`, `purposes`
   (for example `['matching']`, `['biometric']`, `['gossip']`), `text_version` and
   `withdrawn_at`. Rows are only added or marked withdrawn, never rewritten.
2. **Sign-up consent:** written inside the sign-up transaction (feature 01 step 17.6). ID-card and
   face sign-ups add the purpose `biometric`.
3. **Notice check:** `apps/web/src/widgets/app-shell/AppShell.jsx` shows
   `apps/web/src/features/notice-consent/NoticeConsentGate.jsx`. It uses the `useNoticeConsent` hook
   (`packages/features-core/src/settings/index.js`), which calls `getNoticeConsent`
   (`GET /v1/me/consents/notice`). **`apps/api/src/modules/identity/application/biometric.js` →
   `makeBiometricConsent` → `noticeConsentOf`** finds the latest unwithdrawn row with a purpose
   other than `biometric` or `radar` and answers `{ current, accepted, needed }`.
4. **Accept:** `POST /v1/me/consents/notice` → `acceptNotice`. The version must equal
   `privacyNoticeVersion`, else "Accept the current privacy notice to continue." A new row is
   added with the same purposes as before.
5. **Biometric:** `POST /v1/me/consents/biometric` → `giveBiometricConsent` (adds a `biometric`
   row once). `DELETE /v1/me/consents/biometric` → `withdrawBiometricConsent`:
   - Checks the session is live in Postgres (`requireLiveSession`).
   - `consents.withdrawPurpose(userId, 'biometric')`.
   - An **active ID-card or face account** goes back to `pending_review` and all its sessions are
     revoked (`reverify`), because its verification rested on the face check.
   - Emits `user.biometric_withdrawn.v1`; the sign-outs are announced.
   - Listeners: safety (`onBiometricWithdrawn` in `apps/api/src/modules/safety/application/path2.js`)
     deletes the face templates (AWS `DeleteFaces`), reference photo and face checks, unless a legal
     hold is active (then it keeps them and logs a warning); profiles hides the profile until a new
     review passes.
6. **Gossip:** `apps/api/src/modules/identity/application/gossip-consent.js` →
   `giveGossipConsent` needs the current `textVersion`. `withdrawGossipConsent` emits
   `user.gossip_consent_withdrawn.v1`; the gossip module runs `onUserErased` for that person (their
   posts are removed, see [feature 22](22-gossip.md)).
7. **Radar:** `apps/api/src/modules/identity/application/radar-consent.js`, the same pattern;
   `user.radar_consent_withdrawn.v1` → radar `onConsentWithdrawn` stops sharing and deletes live
   state ([feature 23](23-radar.md)).
8. The web hooks for these settings are in `packages/features-core/src/settings/index.js`.

## 6. Data flow with fake examples

`GET /v1/me/consents/notice` → `{ "current": "2026-12-draft-5", "accepted": "2026-12-draft-4", "needed": true }`

`POST /v1/me/consents/notice` with `{ "noticeVersion": "2026-12-draft-5" }`.

## 7. Tables and Redis keys

`identity.consents`, `identity.users` (status), `identity.auth_sessions` (revoked on biometric
withdrawal), `safety.face_templates`, `safety.reference_photos`, `safety.face_checks`,
`platform.outbox`. No Redis keys of its own.

## 8. External services

AWS Rekognition `DeleteFaces` when biometric consent is withdrawn (through safety).

## 9. Security checks and limits

- Consent is version-checked on the server; an old version is refused.
- Biometric consent is always separate and never bundled with the notice.
- Withdrawing biometric consent deletes face data and re-checks the account.
- The consent history is kept as an append-only log.

## 10. What can go wrong

| Problem                                 | Code                | User sees                                                     |
| --------------------------------------- | ------------------- | ------------------------------------------------------------- |
| Old notice version                      | `VALIDATION_FAILED` | "Accept the current privacy notice to continue."              |
| Build cannot show this notice           | —                   | `privacy.notice.unavailable` (client check `isShippedNotice`) |
| Withdrawing biometric on a face account | —                   | Signed out; must verify again                                 |

## 11. Tests that cover it

- `apps/api/test/modules/phase15a/legal.integration.test.js`.
- `apps/api/test/modules/identity/use-cases.test.js`: "a Path 2 sign-up needs the separate
  biometric consent, recorded with the consent".
- `apps/web/e2e/privacy.spec.js`.

## 12. Summary

1. Every agreement is a row in `identity.consents` with a version and purposes.
2. The notice version is checked on the server; a new version triggers a prompt.
3. Biometric, Gossip and Radar consents are separate and can be withdrawn.
4. Withdrawing emits an event; the owning module deletes or hides the related data.
5. Withdrawing biometric consent on an ID or face account sends it back to review.
