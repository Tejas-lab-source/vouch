// @ts-check

/**
 * The club posting guidelines, versioned (Phase 15B, ADR 0046). A club access request names the
 * version the student accepted (`CLUB_GUIDELINES_VERSION` on the server must name one shipped
 * here); a new version is a new entry, and old ones stay so the accepted text can be shown again.
 *
 * LEGAL REVIEW REQUIRED before launch: a structured draft for the review, not legal advice.
 */

/**
 * @typedef {object} ClubGuidelines
 * @property {string} version
 * @property {string} effectiveDate  ISO date
 * @property {'draft' | 'final'} status
 * @property {{ heading: string, points: string[] }[]} sections
 */

/** @type {ClubGuidelines} */
const V2026_12_DRAFT = {
  version: '2026-12-draft',
  effectiveDate: '2026-12-15',
  status: 'draft',
  sections: [
    {
      heading: 'Who can post',
      points: [
        'Officers of a real club of your own college, approved by the Vouch team. Up to 3 people can post for a club.',
        'You post as the club. Your name is never shown, but the Vouch team can see who wrote each post and every edit, and may share it when the law requires.',
        'Club access lasts 12 months and ends when you graduate, leave the club, are banned or delete your account. Tell us if you leave the club.',
      ],
    },
    {
      heading: 'What to post',
      points: [
        'Events and news of your club: meetings, auditions, workshops, competitions, results.',
        'Be accurate: the right date, time, venue and registration link. Update or delete a post that changes.',
        'At most 5 posts per club per day. Your first 3 posts are checked by our team before they are shown.',
      ],
    },
    {
      heading: 'Not allowed',
      points: [
        'Photos of people who did not agree to be shown, intimate images, or anything sexual.',
        'Pretending to be another club, college or person.',
        'Fees or payments that are not genuine, paid promotion without our approval, or asking students to pay anyone outside an official college or event link.',
        'Alcohol, drugs, gambling or betting, weapons, hate, harassment or threats.',
        'Personal phone numbers or contact details of anyone, and anything about a person rather than the club.',
        'Shortened links or links that do not start with https://.',
      ],
    },
    {
      heading: 'What happens if a post breaks the rules',
      points: [
        'Our team can hold, reject or remove a post and will tell you why. Reports of intimate images or impersonation hide a post at once.',
        'Repeated or serious breaks end your club access, and can lead to a ban of your account.',
        'Removed posts are kept hidden for a period the law requires, then erased.',
      ],
    },
  ],
};

/** Every published version, by version id. */
export const CLUB_GUIDELINES = Object.freeze(new Map([[V2026_12_DRAFT.version, V2026_12_DRAFT]]));

/** The version the clients ship with (the server's CLUB_GUIDELINES_VERSION must name one). */
export const LATEST_CLUB_GUIDELINES = V2026_12_DRAFT.version;

/**
 * The guidelines for a version, or null when this build does not ship it.
 * @param {string | null | undefined} version
 * @returns {ClubGuidelines | null}
 */
export function clubGuidelines(version) {
  return (version ? CLUB_GUIDELINES.get(version) : undefined) ?? null;
}
