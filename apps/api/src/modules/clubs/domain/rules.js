// @ts-check

/** The official Vouch club (seeded by the schema migration): staff only, every college. */
export const VOUCH_CLUB_ID = '01900000-0000-7000-8000-00000000c1b0';

/** Club categories (Phase 15B brief). */
export const CLUB_CATEGORIES = Object.freeze([
  'debate',
  'dance',
  'music',
  'drama',
  'tech',
  'sports',
  'cultural',
  'literary',
  'social_service',
  'other',
]);

/**
 * A club name for uniqueness checks: lower-case, letters and digits only, single spaces, with
 * common words that make two names look different dropped ("the", "club", "society").
 * @param {string} name
 */
export function normaliseClubName(name) {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['the', 'club', 'society', 'soc', 'of'].includes(w));
  return (words.join(' ') || name.toLowerCase().trim()).slice(0, 80);
}

/**
 * Who may ask for club access (Phase 15B brief): an active, verified account (college email
 * or student ID), not waiting for review, not banned, and not past its graduation.
 * @param {{ status: string, verificationMethod?: string } | null} facts
 * @param {{ status: string } | null} graduation
 * @returns {'ok' | 'not_active' | 'graduation_lapsed'}
 */
export function accessEligibility(facts, graduation) {
  if (!facts || facts.status !== 'active') return 'not_active';
  if (graduation?.status === 'lapsed') return 'graduation_lapsed';
  return 'ok';
}

/**
 * The status a new or edited post gets after the automatic checks (ADR 0044):
 * - images still being checked: `processing` (published by the image results)
 * - a text rule or an image in review: `in_review`
 * - one of the poster's first `premodPosts` posts, or autopublish off: `in_review`
 * - otherwise `published`
 * @param {{ textReview: boolean, imagesPending: boolean, imagesInReview: boolean, imagesRejected: boolean, priorPublished: number, staff: boolean }} facts
 * @param {{ premodPosts: number, autopublish: boolean }} rules
 * @returns {'processing' | 'in_review' | 'published' | 'rejected'}
 */
export function postStatusAfterChecks(facts, rules) {
  if (facts.imagesRejected) return 'rejected';
  if (facts.textReview || facts.imagesInReview) return 'in_review';
  if (facts.imagesPending) return 'processing';
  if (facts.staff) return 'published';
  if (!rules.autopublish || facts.priorPublished < rules.premodPosts) return 'in_review';
  return 'published';
}

/** Whether an event has ended (it moves to the club page's past events). @param {{ kind: string, startsAt: Date | null, endsAt: Date | null }} post @param {Date} now */
export function eventEnded(post, now) {
  if (post.kind !== 'event' || !post.startsAt) return false;
  return (post.endsAt ?? post.startsAt).getTime() < now.getTime();
}

/** The cursor of a feed page: which section, and where in it. */
/**
 * @typedef {{ section: 'events' | 'updates', at: string, id: string }} FeedCursor
 */

/** @param {FeedCursor} cursor */
export const encodeFeedCursor = (cursor) =>
  Buffer.from(`${cursor.section}|${cursor.at}|${cursor.id}`).toString('base64url');

/**
 * @param {string | undefined} cursor
 * @returns {FeedCursor | null}
 */
export function decodeFeedCursor(cursor) {
  if (!cursor) return null;
  const [section, at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  if (section !== 'events' && section !== 'updates') return null;
  if (Number.isNaN(new Date(at ?? '').getTime())) return null;
  if (!/^[0-9a-f-]{36}$/.test(id ?? '')) return null;
  return { section, at: /** @type {string} */ (at), id: /** @type {string} */ (id) };
}

/** Months later, on the same day (clamped to the month's end). @param {Date} from @param {number} months */
export function addMonths(from, months) {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
