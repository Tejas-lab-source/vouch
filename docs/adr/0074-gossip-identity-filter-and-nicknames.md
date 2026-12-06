# ADR 0074: Gossip identity filter and the nickname list (Phase 19)

Status: accepted — pending owner review (written under the Phase 19 single-run approval, 2026-12-06).

## Context

Gossip is anonymous for the author, but it must not name or identify other people (real names, phone numbers, handles, roll numbers). Authors pick a nickname, which must not be mistakable for a real person or a role.

## Decision

**Normalisation first.** Lower-case; strip symbols and spaces between letters ("r a h u l"); collapse repeated letters ("raaahul"); map leetspeak (0→o, 1→i, 3→e, 4→a, @→a, $→s, 5→s, 7→t); fold Devanagari to a Latin skeleton (a small transliteration table) and handle common Hinglish spellings. The original text is never altered or stored in normalised form.

**Blocked** (the person is told which rule, never the exact word or a score):

- real names: first and last names of **users at the author's college**, from a read-only, names-only published view `profiles.gossip_names_v` (exact, or edit distance 1, or repeated letters);
- a name from the bundled common Indian first-names list: an exact match blocks, a fuzzy match HOLDs;
- a real name inside a nickname pattern ("Mr. Rahul");
- phone numbers (Indian formats, with or without +91), emails, @handles, URLs and domains, and mentions of Instagram, Snapchat or Telegram;
- roll or enrolment numbers (a configurable regex per college in `gossip.college_rules`, with a default `GOSSIP_ROLL_REGEX`);
- room or hostel numbers combined with branch or year descriptors (heuristic: HOLD).

**Allowed:** the listed nicknames, generic words, campus places ("canteen", "library", "H4" alone).

**False positives** (Rose, Sunny, Hero, Prince, Raja): an exact match to a **real user at that college** blocks; a match to the common-names list alone HOLDs for a human (it does not block).

**Live hints.** `POST /v1/gossip/precheck` runs Layer 1 only (rate-limited, returns categories such as `name`, `phone`, `link`, never the matching word), so the composer can warn while typing. The precheck is advisory; submit always re-checks.

**Nicknames.** A global, admin-managed list (`gossip.nicknames`) with a per-college enable flag (`gossip.college_nicknames`). Seeded with 20 clearly fictional nicknames. A nickname must not contain a real role title (HOD, Warden, Dean, Sir, Madam, Professor, Principal, Director). On create or edit, and nightly, each nickname is checked against real names at each college: a collision disables it for that college and flags it for an admin. Composer shows nicknames as tappable chips; the nickname is stored as chosen text on the post.

**Source of the first-names list.** A short list of common Indian first names written for this project (no third-party dataset, so there is no license to carry). The admin blocklist editor can add names (category `name`).

## Alternatives considered

- Blocking every name-like word: too many false positives.
- Machine-learning NER: not available offline, not explainable, out of scope.

## Consequences

- If the names view or the nickname data cannot be loaded, posts HOLD (ADR 0073).
- Names of users at the college are read, never stored by Gossip: the filter holds them in memory per request, cached for `GOSSIP_NAMES_CACHE_SECONDS`.
