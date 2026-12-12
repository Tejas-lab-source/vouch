# ADR 0119: Sign-up collects the first name (Phase 24)

Status: accepted — owner approved (Phase 24 single-run approval, 2026-12-12).

## Decision

- `SignupDetails.firstName` (optional in the schema for old clients; new clients send it): same
  rules as the profile name. It travels in `user.created.v1` (`firstName`, optional, additive) and
  `createEmptyProfile` stores it. Without it, the name is collected in the hub as before.
- The name is profile data: it is never stored in identity or written to logs.
- The email path shows the college read-only ("Verified as a <college> student"); the ID-card path
  keeps its college picker. 18+ checks are unchanged.
