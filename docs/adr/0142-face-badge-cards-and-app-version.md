# ADR 0142: "Face verified" badge, cards without a college, minimum app version 1.1.0

Status: accepted — owner approved (Phase 30, D4, decision 7; 2026-12-28).

## Decision

- A face account's card and profile show **"Face verified"**, never "College verified", "ID
  verified" or a college chip (D4). The card field `verification` gains `'face'` (additive).
- **Minimum app version 1.1.0 (decision 7):** older apps cannot show face accounts correctly,
  so the combined check (ADR 0138) needs `APP_MIN_SUPPORTED_VERSION` ≥ 1.1.0 before face
  sign-up opens. Web and mobile report 1.1.0; the admin app is raised to 1.1.0 too, because the
  version gate applies to its staff requests as well and would otherwise lock staff out.
