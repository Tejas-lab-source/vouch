// @ts-check

/** The official Vouch club (seeded by the schema migration): staff only, every college. */
export const VOUCH_CLUB_ID = '01900000-0000-7000-8000-00000000c1b0';

/** Club categories (Phase 26, owner decision O8; the 15B value stays in `legacy_category`). */
export const CLUB_CATEGORIES = Object.freeze([
  'tech',
  'cultural',
  'dance_music',
  'sports',
  'literary',
  'entrepreneurship',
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

/** The Phase 15B categories, still what users and staff see while `clubs.v1` is off. */
export const LEGACY_CLUB_CATEGORIES = Object.freeze([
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

const TO_CURRENT = new Map([
  ['debate', 'literary'],
  ['dance', 'dance_music'],
  ['music', 'dance_music'],
  ['drama', 'cultural'],
]);
const TO_LEGACY = new Map([
  ['dance_music', 'dance'],
  ['entrepreneurship', 'other'],
]);

/**
 * A category from a request, which may be a Phase 15B value (clients with `clubs.v1` off): the
 * category to store and the 15B value to keep beside it (null when it is a current value).
 * @param {string} value
 * @returns {{ category: string, legacyCategory: string | null }}
 */
export function categoryInput(value) {
  const current = TO_CURRENT.get(value);
  if (current) return { category: current, legacyCategory: value };
  return { category: value, legacyCategory: null };
}

/**
 * The Phase 15B category of a club (shown while `clubs.v1` is off): the kept value, or the
 * nearest 15B one for a club categorised since.
 * @param {{ category: string, legacyCategory?: string | null }} club
 */
export const legacyCategoryOf = (club) =>
  club.legacyCategory ?? TO_LEGACY.get(club.category) ?? club.category;

/**
 * The category a viewer sees. @param {{ category: string, legacyCategory?: string | null }} club
 * @param {boolean} clubsV1
 */
export const shownCategory = (club, clubsV1) => (clubsV1 ? club.category : legacyCategoryOf(club));

/** The Phase 15B status while `clubs.v1` is off: suspended and unclaimed were "hidden". @param {string} status @param {boolean} clubsV1 */
export const shownStatus = (status, clubsV1) =>
  clubsV1 || status === 'active' ? status : 'hidden';

/** Phase 26: member roles, on `clubs.grants` (owner: no new member table). */
export const CLUB_ROLES = Object.freeze(['admin', 'editor']);

/** Phase 26: club statuses. `suspended` was "hidden" in Phase 15B; `unclaimed` waits for a claim. */
export const CLUB_STATUSES = Object.freeze(['unclaimed', 'active', 'suspended']);

/**
 * Phase 26 (owner rule): only verified students of the club's college and campus may follow it.
 * A club with no campus is college-wide; the official Vouch club is for everyone verified.
 * @param {{ eligibility: 'ok' | 'not_active' | 'graduation_lapsed', user: { collegeId: string, campusId?: string | null }, club: { collegeId: string | null, campusId?: string | null, official?: boolean } }} facts
 * @returns {'ok' | 'not_active' | 'graduation_lapsed' | 'other_college' | 'other_campus'}
 */
export function followEligibility({ eligibility, user, club }) {
  if (eligibility !== 'ok') return eligibility;
  if (club.official) return 'ok';
  if (!club.collegeId || club.collegeId !== user.collegeId) return 'other_college';
  if (club.campusId && club.campusId !== (user.campusId ?? null)) return 'other_campus';
  return 'ok';
}

/** Phase 26: what a member role may do on its club page. @param {string | null | undefined} role */
export const memberRights = (role) => ({
  post: role === 'admin' || role === 'editor',
  editOwnPosts: role === 'admin' || role === 'editor',
  deleteAnyPost: role === 'admin',
  pin: role === 'admin',
  editPage: role === 'admin',
  manageMembers: role === 'admin',
});

/**
 * A URL slug from a club name (same rule as the database's `clubs.slugify`).
 * @param {string} name
 */
export function clubSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/^-+|-+$/g, '');
  return base || 'club';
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
