# ADR 0139: The student-verified rule, locked features and "Only show verified students"

Status: accepted — owner approved (Phase 30, D1, decisions 1–2, correction A4; 2026-12-28).

## Decision

- **Student-verified** means: joined with a college email, or a moderator approved a student ID.
  A face account is _face verified_ until its student ID is approved. The rule lives in one place
  on the server (`identity.student_status_v`, used by the shared visibility policy in SQL).
- **Locked for face accounts (D1, decision 2):** Clubs and the Feed, College Hub, Events, Gossip,
  Radar and People Search. The server refuses them (`STUDENT_VERIFICATION_REQUIRED`); the apps
  hide the tabs and show "Upload student ID" in their place. Profile, Discover, likes, matches,
  chat, safety and settings work.
- **"Only show verified students" (decision 1, A4):** a discovery setting, **off by default**,
  offered to student-verified members. It works both ways: with it on you see only verified
  students and only they see you. Before a student first sees any face account they get a
  one-time notice with the same switch ("Show everyone" / "Verified students only"); the server
  keeps face accounts out of their deck until the notice is answered.
- **Claims (A4):** every "verified students only" marketing claim is listed with replacements in
  `docs/legal/verified-students-claims.md` (ADR 0143) — a launch blocker.
