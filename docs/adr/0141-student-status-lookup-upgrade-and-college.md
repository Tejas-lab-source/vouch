# ADR 0141: Student status lookup, the student-ID upgrade and the confirmed college

Status: accepted — owner approved (Phase 30, D6, decisions 3 and 10, corrections A2 and A3; 2026-12-28).

## Decision

- **Server lookup (A2):** access tokens may carry an `sv` hint for clients, but the server never
  trusts it for access: every locked route looks the student status up (cached briefly, cleared on
  change). Old tokens without `sv` neither lock anyone out nor let anyone in.
- **Upgrade:** an active face account opens `/verify?upgrade=1`: a fresh live check, then both
  sides of the student ID, then a moderator. Approval emits `verification.student_confirmed.v1`.
- **Claimed college (A3, decision 10):** chosen at sign-up, internal only, used for the general
  discovery pool; never shown, never counts for "only my college", clubs or college features. On
  ID approval the moderator confirms the college the ID shows; a different college is an audited
  correction.
- **Graduation (D6, decision 3):** the graduation year is asked at sign-up; the graduation lapse
  applies only once the account is student-verified and a year is set.
