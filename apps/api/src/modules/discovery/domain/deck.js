// @ts-check

/** Deck sizes (roadmap Phase 7, ARCHITECTURE.md 8.5). */
export const DECK = Object.freeze({
  /** Candidates read from the published views per build. */
  candidateLimit: 500,
  /** Ranked ids stored per deck. */
  size: 50,
  /** Cards per `GET /v1/deck` page. */
  page: 10,
  /** A refill is queued when fewer remain. */
  refillBelow: 20,
  /** Decks and served sets expire after 24 hours. */
  ttlSeconds: 24 * 3600,
  /** Random offset of a deck's TTL, either way, so decks built together do not expire together. */
  ttlJitterSeconds: 2 * 3600,
  /** Diversification applies to the first slots. */
  diversifySlots: 10,
});

/**
 * Whole years between a birth date and `today` (calendar dates, UTC).
 * @param {string} birthDate  `YYYY-MM-DD`
 * @param {Date} today
 */
export function ageOn(birthDate, today) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const years = today.getUTCFullYear() - (y ?? 0);
  const beforeBirthday =
    today.getUTCMonth() + 1 < (m ?? 1) ||
    (today.getUTCMonth() + 1 === m && today.getUTCDate() < (d ?? 1));
  return beforeBirthday ? years - 1 : years;
}

/**
 * Whether two people want each other: each one's gender is in the other's interests, and each
 * one's age is in the other's range.
 *
 * @typedef {{ gender: number, interestedIn: readonly number[], age: number, minAge: number, maxAge: number }} Preferences
 */

/**
 * @param {Preferences} a
 * @param {Preferences} b
 */
export function mutuallyInterested(a, b) {
  const wants = (/** @type {Preferences} */ x, /** @type {Preferences} */ y) =>
    x.interestedIn.includes(y.gender) && y.age >= x.minAge && y.age <= x.maxAge;
  return wants(a, b) && wants(b, a);
}

/**
 * A deck's lifetime: 24 h plus or minus 2 h (Phase 17, ADR 0058).
 * @param {() => number} [random]
 */
export function deckTtlSeconds(random = Math.random) {
  const jitter = Math.round((random() * 2 - 1) * DECK.ttlJitterSeconds);
  return DECK.ttlSeconds + jitter;
}

/** BullMQ priorities: lower runs first. First and empty decks beat routine refills. */
export const BUILD_PRIORITY = Object.freeze({
  initial: 1,
  eligibility_changed: 2,
  // Phase 24 (ADR 0114): a discovery settings change is as urgent as an eligibility change.
  settings_changed: 2,
  refill: 5,
  // Phase 24 (ADR 0120): an edit that only changes ranking, coalesced (delayed) and low priority.
  profile_tuned: 5,
});
