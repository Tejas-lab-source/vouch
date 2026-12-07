// @ts-check
import { EVENT_PAYMENT_NOTICE } from '@vouch/contracts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Which flag turns a tier on (ADR 0104). `low` is `events.v1`; the two high-risk tiers have their
 * own flag and need `events.v1` as well.
 * @param {'low' | 'private_venue' | 'trip'} tier
 */
export const flagOfTier = (tier) =>
  tier === 'private_venue' ? 'events.private_venues' : tier === 'trip' ? 'events.trips' : 'events.v1';

/**
 * Whether a tier can be created or seen at all. Everything needs `events.v1`.
 * @param {'low' | 'private_venue' | 'trip'} tier
 * @param {{ v1: boolean, privateVenues: boolean, trips: boolean }} flags
 */
export function tierAvailable(tier, flags) {
  if (!flags.v1) return false;
  if (tier === 'private_venue') return flags.privateVenues;
  if (tier === 'trip') return flags.trips;
  return true;
}

/**
 * Approval routing (ADR 0106). Pure.
 * - `unavailable`: the tier's flag is off (the event cannot exist).
 * - `admin`: high-risk tiers, and every event of a host on probation.
 * - `auto_live`: low-risk, host past probation, once text and image moderation pass.
 * @param {{ tier: 'low' | 'private_venue' | 'trip', hostType: 'student_host' | 'verified_organiser', eventsDecided: number, probationEvents: number, flags: { v1: boolean, privateVenues: boolean, trips: boolean } }} input
 * @returns {'unavailable' | 'admin' | 'auto_live'}
 */
export function routeEvent({ tier, eventsDecided, probationEvents, flags }) {
  if (!tierAvailable(tier, flags)) return 'unavailable';
  if (tier !== 'low') return 'admin';
  return eventsDecided < probationEvents ? 'admin' : 'auto_live';
}

/**
 * Who may host a category (ADR 0105): students host low-risk and, with the flag, private venues;
 * only Verified Organisers host trips, and only they may take money upfront.
 * @param {{ tier: string, hostType: string }} input
 */
export const hostMayHost = ({ tier, hostType }) =>
  tier === 'trip' ? hostType === 'verified_organiser' : true;

/** @param {{ hostType: string, tier: string, costKind: string }} input */
export const costAllowed = ({ hostType, tier, costKind }) =>
  costKind !== 'upfront' || (hostType === 'verified_organiser' && tier === 'trip');

/**
 * Money, contact and link scan (ADR 0109). Returns the kinds found; empty means clean. The check
 * is deliberately blunt: a host who needs a phone number or a UPI id is steered to the app.
 * @param {string} text
 * @returns {string[]}
 */
export function scanForContact(text) {
  const found = new Set();
  const t = text.normalize('NFKC');
  const squeezed = t.replace(/[\s().-]/g, '');
  if (/(?:\+?91)?[6-9]\d{9}/.test(squeezed)) found.add('phone');
  if (/\b[a-z0-9._-]{2,}@[a-z]{2,}\b/i.test(t) && !/\w@\w+\.\w/.test(t)) found.add('upi');
  if (/\w@\w+\.\w{2,}/.test(t)) found.add('email');
  if (/\b(?:https?:\/\/|www\.)\S+/i.test(t) || /\b[a-z0-9-]+\.(?:com|in|me|io|co|app|link|xyz|ly)\b/i.test(t))
    found.add('link');
  if (/(?:^|\s)@[a-z0-9._]{3,}/i.test(t)) found.add('handle');
  if (/\b(?:upi|gpay|google ?pay|phone ?pe|paytm|bhim)\b/i.test(t)) found.add('payment');
  if (/\b(?:whats ?app|telegram|insta(?:gram)?|snap(?:chat)?)\b/i.test(t) && /\d|@/.test(t))
    found.add('handle');
  return [...found];
}

/**
 * The window in which a private address can be opened (ADR 0107).
 * @param {{ startsAt: Date, endsAt: Date }} event @param {{ revealHours: number, afterHours: number }} s
 */
export function addressWindow(event, s) {
  return {
    opensAt: new Date(event.startsAt.getTime() - s.revealHours * HOUR_MS),
    closesAt: new Date(event.endsAt.getTime() + s.afterHours * HOUR_MS),
  };
}

/** @param {Date} now @param {{ opensAt: Date, closesAt: Date }} w */
export const inWindow = (now, w) => now >= w.opensAt && now <= w.closesAt;

/** Section of the Events tab (ADR 0112), in the viewer's day. @param {Date} startsAt @param {Date} now */
export function sectionOf(startsAt, now) {
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const diff = startsAt.getTime() - dayStart.getTime();
  if (diff < DAY_MS) return 'today';
  const dow = startsAt.getUTCDay();
  if (diff < 7 * DAY_MS && (dow === 0 || dow === 5 || dow === 6)) return 'weekend';
  if (diff < 7 * DAY_MS) return 'week';
  return 'later';
}

/**
 * Changes attendees must hear about (ADR 0108): date, venue, cost.
 * @param {any} before @param {any} after
 */
export function significantChange(before, after) {
  return (
    before.startsAt.getTime() !== after.startsAt.getTime() ||
    before.endsAt.getTime() !== after.endsAt.getTime() ||
    before.venueType !== after.venueType ||
    before.localityId !== after.localityId ||
    before.costKind !== after.costKind ||
    before.costAmount !== after.costAmount
  );
}

/** @param {string} costKind */
export const paymentNoticeFor = (costKind) => (costKind === 'free' ? null : EVENT_PAYMENT_NOTICE);

/**
 * Host auto-pause (ADR 0110): upheld reports in the window, or a low average over enough ratings.
 * @param {{ upheld: number, ratingCount: number, ratingAverage: number | null }} facts
 * @param {{ upheldReports: number, minRating: number, minRatings: number }} s
 */
export function shouldPauseHost(facts, s) {
  if (facts.upheld >= s.upheldReports) return 'upheld_reports';
  if (
    facts.ratingAverage !== null &&
    facts.ratingCount >= s.minRatings &&
    facts.ratingAverage < s.minRating
  )
    return 'low_rating';
  return null;
}

/** @param {string | undefined} list `label:number` pairs from EVENTS_EMERGENCY_NUMBERS */
export const parseEmergency = (list) =>
  (list ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [label, number] = p.split(':').map((x) => x.trim());
      return label && number ? { label, number } : null;
    })
    .filter((x) => x !== null);
