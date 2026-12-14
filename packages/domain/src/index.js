// @ts-check

/** The minimum age to use Vouch (the same rule as the backend's identity domain). */
export const MIN_AGE = 18;

/**
 * Whole years between a birth date and `today` (calendar dates, UTC). Mirrors
 * `apps/api/src/modules/identity/domain/age.js`, so the client refuses what the server would.
 * @param {string} birthDate  `YYYY-MM-DD`
 * @param {Date} today
 */
export function ageOn(birthDate, today) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const years = today.getUTCFullYear() - (y ?? 0);
  const beforeBirthday =
    today.getUTCMonth() + 1 < (m ?? 1) ||
    (today.getUTCMonth() + 1 === (m ?? 1) && today.getUTCDate() < (d ?? 1));
  return beforeBirthday ? years - 1 : years;
}

/** @param {string} birthDate @param {Date} today */
export const isAdult = (birthDate, today) =>
  isIsoDate(birthDate) && ageOn(birthDate, today) >= MIN_AGE;

/** A real calendar date in `YYYY-MM-DD`. @param {string} value */
export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A plausible email (the server decides which domains are allowed). @param {string} value */
export const isEmail = (value) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** A six-digit sign-in code. @param {string} value */
export const isOtp = (value) => /^\d{6}$/.test(value);

/**
 * Relative time in English ("now", "5 min", "3 h", "2 d", then a date).
 * @param {Date} at
 * @param {Date} now
 */
export function relativeTime(at, now) {
  const seconds = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)} d`;
  return at.toISOString().slice(0, 10);
}

/**
 * Compares two `x.y.z` versions (the forced-update check against `minSupportedVersion`).
 * @param {string} a
 * @param {string} b
 * @returns {number} negative, zero or positive
 */
export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i += 1) {
    const diff = (x?.at(i) ?? 0) - (y?.at(i) ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** A badge count: "99+" above 99. @param {number} n */
export const formatCount = (n) => (n > 99 ? '99+' : String(Math.max(0, Math.trunc(n))));

/**
 * An Indian mobile number in E.164 (`+91` and 10 digits starting 6–9), or null (Phase 15A:
 * Path 2 phone OTP is India only). Accepts spaces, dashes, a leading 0, `91` or `+91`.
 * @param {string} input
 * @returns {string | null}
 */
export function normaliseIndianMobile(input) {
  let digits = String(input).replace(/[\s\-().]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

/** The last four digits for display (`+91 ••••• •1234`). @param {string} e164 */
export function maskPhone(e164) {
  return `+91 ••••• •${e164.slice(-4)}`;
}

// --- Phase 15A, Stage 4: reporting, in-chat safety tips, victim help ----------------------

/**
 * The report categories a student picks from, in order, with what the form asks next.
 * `photos`: offer to pick the photos; `messages`: offer to pick chat messages; `help`: show
 * the victim help screen after sending. `fake_profile` asks "are these your photos?" (then it
 * is handled as impersonation, ADR 0033); `underage` is a suspected minor.
 * @type {readonly { code: string, key: string, photos: boolean, messages: boolean, help: boolean }[]}
 */
export const REPORT_CATEGORIES = Object.freeze([
  {
    code: 'intimate_image',
    key: 'safety.reason.intimateImage',
    photos: true,
    messages: true,
    help: true,
  },
  {
    code: 'blackmail_extortion',
    key: 'safety.reason.blackmail',
    photos: false,
    messages: true,
    help: true,
  },
  { code: 'threat', key: 'safety.reason.threat', photos: false, messages: true, help: true },
  {
    code: 'harassment',
    key: 'safety.reason.harassment',
    photos: false,
    messages: true,
    help: false,
  },
  {
    code: 'sexual_content',
    key: 'safety.reason.sexualContent',
    photos: true,
    messages: true,
    help: false,
  },
  { code: 'nudity', key: 'safety.reason.nudity', photos: true, messages: false, help: false },
  {
    code: 'fake_profile',
    key: 'safety.reason.fakeProfile',
    photos: true,
    messages: false,
    help: false,
  },
  { code: 'underage', key: 'safety.reason.underage', photos: false, messages: false, help: false },
  { code: 'spam', key: 'safety.reason.spam', photos: false, messages: true, help: false },
  { code: 'other', key: 'safety.reason.other', photos: false, messages: true, help: false },
]);

/** @param {string} code */
export const reportCategory = (code) => REPORT_CATEGORIES.find((c) => c.code === code) ?? null;

/** Help for someone being threatened or blackmailed (India). */
export const VICTIM_HELP = Object.freeze({
  helpline: '1930',
  portal: 'https://cybercrime.gov.in',
});

const TIP_MONEY = ['money', 'upi', 'paytm', 'gpay', 'phonepe', 'rupees', 'rs', 'loan', 'lend'];
const TIP_ASK = ['send', 'pay', 'transfer', 'need', 'lend', 'give'];
const TIP_APPS = ['whatsapp', 'telegram', 'snapchat', 'snap', 'insta', 'instagram', 'signal'];
const TIP_MEDIA = ['pic', 'pics', 'photo', 'photos', 'nudes', 'video', 'videos', 'selfie'];

/**
 * A short in-chat safety tip for a message from the other person, or null. Shown under the
 * message on this device only; nothing is sent anywhere. Plain word matching (no regexes).
 * @param {string} text
 * @returns {'safety.chatTip.money' | 'safety.chatTip.offPlatform' | 'safety.chatTip.photos' | null}
 */
export function chatSafetyTip(text) {
  const words = new Set(
    String(text)
      .toLowerCase()
      .slice(0, 4000)
      .split(/[^a-z0-9₹@]+/)
      .filter(Boolean),
  );
  const any = (/** @type {string[]} */ list) => list.some((w) => words.has(w));
  if (words.has('₹') || (any(TIP_MONEY) && any(TIP_ASK))) return 'safety.chatTip.money';
  if (any(TIP_MEDIA) && any(['send', 'share', 'more', 'private'])) return 'safety.chatTip.photos';
  if (any(TIP_APPS)) return 'safety.chatTip.offPlatform';
  return null;
}

// Phase 26 follow-up: club placeholder logos and cover limits.
export {
  CLUB_COVER,
  clubCategoryColours,
  clubInitials,
  clubPlaceholderLogo,
  fitsClubCover,
  tokenCssVar,
} from './club-images.js';
