# ADR 0096: Game invite and consent flow (Phase 22)

Status: accepted — pending owner review (written under the Phase 22 single-run approval, 2026-12-07).

## Decision

One player sends an invite (game, intensity, deck, language). The other must accept or decline. **Declining is silent**: the inviter sees only that the invite is no longer open ("Maybe later"); no name, no "declined" wording, nothing shaming. Invites expire (default 24 h, `CHAT_GAMES_INVITE_TTL_HOURS`); expiry is also silent. At most `CHAT_GAMES_INVITES_PER_DAY` (default 6) invites per conversation per rolling day. Skip and End are always available to both, with no penalty text, no scores that rank people, no streaks, no "you lost". Accepting is the only way a game starts: nothing is posted for the invitee to answer before that.
