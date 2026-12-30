// @ts-check
import { OPERATOR, OPERATOR_LINE } from './operator.js';

/**
 * The privacy notice, versioned (Phase 14, DPDP Act 2023 and Rules 2025). The server names the
 * current version (`PRIVACY_NOTICE_VERSION`, served in `GET /v1/config`); sign-up records which
 * version the student accepted (`identity.consents`). A new version is a new entry here: old
 * versions stay, so the text a student agreed to can always be shown again.
 *
 * LEGAL REVIEW REQUIRED before launch: this text is a structured draft written for the review,
 * not legal advice. Items in [brackets] are placeholders listed in the Phase 14 report's
 * "Before launch" section.
 */

/**
 * @typedef {object} NoticeSection
 * @property {string} heading
 * @property {string[]} paragraphs
 *
 * @typedef {object} PrivacyNotice
 * @property {string} version
 * @property {string} effectiveDate  ISO date
 * @property {'draft' | 'final'} status
 * @property {NoticeSection[]} sections
 */

/** Placeholders, shown as is until filled in before launch. */
export const NOTICE_PLACEHOLDERS = Object.freeze({
  company: '[Company legal name and registered address]',
  grievanceOfficer: '[Grievance officer name]',
  grievanceEmail: '[grievance@vouch.example]',
  supportEmail: '[support@vouch.example]',
});

const P = NOTICE_PLACEHOLDERS;

/** @type {PrivacyNotice} */
const V2026_11_DRAFT = {
  version: '2026-11-draft',
  effectiveDate: '2026-11-23',
  status: 'draft',
  sections: [
    {
      heading: 'Who we are',
      paragraphs: [
        `Vouch is run by ${P.company} (the "Data Fiduciary"). This notice explains what personal data we process, why, for how long, and your rights. Contact us at ${P.supportEmail}.`,
      ],
    },
    {
      heading: 'What we collect',
      paragraphs: [
        'Your college email address, used once to verify you are a student. We keep only a keyed fingerprint of it, never the address itself.',
        'Your date of birth (to confirm you are 18 or over), graduation year and college.',
        'Your profile: name, gender, who you are interested in, bio, profile sections you choose to fill in, and photos. Photos are re-encoded and their location and camera data removed.',
        'Your activity: likes and passes, matches, messages you send, blocks and reports you make, and device push tokens.',
        'If you verify with a student ID card: the ID image and a selfie, kept only until a moderator decides and then deleted within 30 days.',
        'During the invite-only beta: which invite code admitted your account.',
        'Technical data needed to run the service securely: device type, app version, IP address in security logs, and request identifiers. Logs never contain your messages or contact details.',
        'Error reports when the app or the service fails: the error, where it happened, the app version and the page or screen. We remove email addresses, sign-in tokens and message text from them before they are sent.',
      ],
    },
    {
      heading: 'Why we use it',
      paragraphs: [
        'To verify you are a student at your college, show your profile to other students on your campus, make matches, deliver messages and notifications, and keep the community safe (moderation of reports and photos, bans).',
        'We do not sell your data, show advertising, or use your messages for anything other than delivering them (and, if a message is reported, letting a moderator review the reported conversation).',
      ],
    },
    {
      heading: 'Your consent',
      paragraphs: [
        'We process your data on the basis of the consent you give when you sign up, for the purposes above. You can withdraw consent at any time by deleting your account in Settings. Withdrawing consent does not affect processing that took place before.',
        'Read receipts are off unless you turn them on, and only work when both people share them.',
      ],
    },
    {
      heading: 'Who processes it for us',
      paragraphs: [
        'We use service providers that process data only on our instructions: hosting and database (Render), photo storage and delivery (Cloudflare), email delivery (Resend), push notifications (Expo, Apple and Google), photo moderation (Amazon Web Services), bot protection (Cloudflare Turnstile), error reports (Sentry) and service monitoring (Grafana Labs). Some of them may process data outside India, with safeguards required by law.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'While your account is active. When you delete your account, your profile, photos, messages you sent, likes, blocks and settings are erased within 30 days. A match is anonymised, and the other person keeps their own messages.',
        'Kept longer, only where needed: records of your consent (as proof), reports about you and bans (for safety, report evidence deleted one year after the report closes), and security logs (up to 90 days).',
        'Error reports are kept for up to 30 days. Nightly database backups are kept for 14 days, so data you erase also leaves the backups within that time.',
      ],
    },
    {
      heading: 'Your rights',
      paragraphs: [
        'You can access a copy of your data (Settings → Download my data), correct your profile at any time, erase your data by deleting your account, and nominate another person to exercise your rights if you die or become unable to.',
        `You can raise a grievance with our grievance officer, ${P.grievanceOfficer}, at ${P.grievanceEmail}. We respond within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.`,
      ],
    },
    {
      heading: 'Age',
      paragraphs: [
        'Vouch is only for students aged 18 or over. We do not knowingly process data of children; an account found to belong to someone under 18 is removed.',
      ],
    },
    {
      heading: 'Security and breaches',
      paragraphs: [
        'Data is encrypted in transit and at rest with our providers. If a personal data breach affects you, we will tell you and the Data Protection Board without delay, as the law requires.',
      ],
    },
    {
      heading: 'Changes to this notice',
      paragraphs: [
        'If we change how we use your data, we will publish a new version here and ask for your consent again where the law requires it.',
      ],
    },
  ],
};

/**
 * Phase 15A (Trust & Verification). Adds: the student-ID path (personal email, phone, a short
 * live face check and its biometric data, with a separate consent), encrypted contact data,
 * single login and sign-in alerts, the safety measures (priority handling of intimate images,
 * chat scanning, warnings, appeals), lawful disclosures and the grievance and takedown form.
 * Every retention period here is configurable and marked for the lawyer.
 * @type {PrivacyNotice}
 */
const V2026_12_DRAFT = {
  version: '2026-12-draft',
  effectiveDate: '2026-12-01',
  status: 'draft',
  sections: [
    V2026_11_DRAFT.sections[0],
    {
      heading: 'What we collect',
      paragraphs: [
        'Your college email address, to verify you are a student. We keep a keyed fingerprint of it to recognise you, and the address itself encrypted, so we can send you sign-in alerts and appeal decisions.',
        'If you do not have a college email, you can verify with your student ID instead: a personal email, a mobile number (checked with a code by SMS), a clear photo of your face (the reference photo), a short live face check, and both sides of your student ID. Your phone number is kept the same way as your email: a fingerprint plus the encrypted number.',
        'Your date of birth (to confirm you are 18 or over), graduation year and college. We ask college-email students to confirm with their college email after graduation day.',
        'Your profile: name, gender, who you are interested in, bio, profile sections you choose to fill in, and photos. Photos are re-encoded and their location and camera data removed.',
        'Your activity: likes and passes, matches, messages you send, blocks and reports you make, warnings and appeals, and device push tokens. A random installation id per device tells a new device from a known one.',
        'Technical data needed to run the service securely: device type, app version, IP address in security logs, and request identifiers. Logs never contain your messages or contact details.',
        'Error reports when the app or the service fails: the error, where it happened, the app version and the page or screen. We remove email addresses, sign-in tokens and message text from them before they are sent.',
      ],
    },
    {
      heading: 'Biometric data (the live face check)',
      paragraphs: [
        'Only if you verify with a student ID, or a moderator asks you to confirm it is you. We ask for a separate consent first, and you can refuse: then you can verify with a college email instead.',
        'The live face check is run by Amazon Web Services in Mumbai. The video is not stored by us or by the provider. One frame from it is kept, encrypted, only until a moderator decides (30 days at most), then deleted.',
        'To stop one person from making several accounts, a mathematical template of your face (not a photo) is kept while your account exists. It is compared only with templates of other Vouch accounts. Your reference photo is kept, encrypted, for the same time.',
        'If your account is banned, your face template is kept while the ban lasts, so the same person cannot sign up again; it is deleted when the ban ends or an appeal succeeds. If a legal hold applies, deletion waits until the hold is released.',
        'Your ID card images are kept, encrypted, until a moderator decides and are deleted within 30 days of the decision. We never compare your profile photos with your face automatically, and your profile photos do not have to show your face.',
        'When a moderator asks you to confirm it is you: if you verified with a student ID, the live check is compared with your reference photo. Otherwise no automatic comparison is made: a moderator looks at the kept frame next to your profile photos and decides. A photo without a face is never a reason to fail.',
        'You can withdraw this consent in Settings. We then delete your face template and reference photo, and your account goes back to waiting for review until you verify again.',
      ],
    },
    {
      heading: 'Why we use it',
      paragraphs: [
        'To verify you are a student at your college, show your profile to other students on your campus, make matches, deliver messages and notifications, and keep the community safe.',
        'Safety: reports of intimate images shared without consent, or of someone pretending to be you, are hidden at once and reviewed by a person within 2 hours. Messages are checked against a few fixed rules (money requests, threats, someone saying they are under 18, threats to share photos); a matching message and the 5 before it are shown to a moderator. Nothing else in your chats is read.',
        'Security: one active sign-in per account. A sign-in on a new device is announced to you by email and notification, with a link to sign it out.',
        'We do not sell your data, show advertising, or use your messages for anything other than delivering them and the safety checks above.',
      ],
    },
    {
      heading: 'Your consent',
      paragraphs: [
        'We process your data on the basis of the consent you give when you sign up, for the purposes above, and the separate consent for the live face check. You can withdraw consent at any time: the face check consent in Settings, everything else by deleting your account. Withdrawing consent does not affect processing that took place before.',
        'Read receipts are off unless you turn them on, and only work when both people share them. "Only my college" is off unless you turn it on.',
      ],
    },
    {
      heading: 'Who processes it for us',
      paragraphs: [
        'We use service providers that process data only on our instructions: hosting and database (Render), photo and file storage and delivery (Cloudflare), email delivery (Resend), SMS codes (MSG91), push notifications (Expo, Apple and Google), photo moderation and the live face check (Amazon Web Services, Mumbai), bot protection (Cloudflare Turnstile), error reports (Sentry) and service monitoring (Grafana Labs). Some of them may process data outside India, with safeguards required by law.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'While your account is active. When you delete your account, your profile, photos, messages you sent, likes, blocks and settings are erased within 30 days. A match is anonymised, and the other person keeps their own messages.',
        'Kept longer, only where needed: records of your consent (as proof), reports about you, bans and appeals (for safety; report evidence and flagged messages deleted one year after the case closes), your encrypted contact details and verification records for [LEGAL_RETENTION_DAYS] days after deletion where the law requires it, and security logs (up to 90 days).',
        'If we receive a lawful order about your account, the data it covers is kept (a legal hold) until the order is dealt with, even if you delete your account; it is then erased as above.',
        'Error reports are kept for up to 30 days. Nightly database backups are kept for 14 days, so data you erase also leaves the backups within that time.',
      ],
    },
    {
      heading: 'Disclosure to authorities',
      paragraphs: [
        'We disclose data to the police, a court or another authority only when the law requires it, for a specific account and request. Two administrators must approve each disclosure, every disclosure is recorded, and only the data the request covers is included.',
      ],
    },
    {
      heading: 'Your rights',
      paragraphs: [
        'You can access a copy of your data (Settings → Download my data), correct your profile at any time, erase your data by deleting your account, and nominate another person to exercise your rights if you die or become unable to.',
        `You can raise a grievance, report intimate images shared without consent, or report someone pretending to be you, on our grievance page, also without an account. We acknowledge every complaint within 24 hours and resolve it within 7 days; intimate images and impersonation are acted on within 2 hours. Our grievance officer is ${P.grievanceOfficer}, at ${P.grievanceEmail}. If you are not satisfied, you can complain to the Data Protection Board of India.`,
        'If your account is banned, you can appeal once; a moderator reviews the appeal.',
      ],
    },
    ...V2026_11_DRAFT.sections.slice(7),
  ],
};

/**
 * Phase 15B (the club feed; owner decision D10: the default version, existing consents are asked
 * again at the next sign-in). Adds club access requests (the sealed proof and faculty
 * coordinator), club posts and their anonymity, Interested and Hide this club, and their
 * retention. LEGAL REVIEW REQUIRED, like every draft.
 * @type {PrivacyNotice}
 */
const V2026_12_DRAFT_2 = {
  version: '2026-12-draft-2',
  effectiveDate: '2026-12-15',
  status: 'draft',
  sections: V2026_12_DRAFT.sections.flatMap((section) => {
    if (section.heading === 'What we collect') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            "If you ask to post for a college club: your role in the club, the club's public link, your faculty coordinator's name and email, and optionally a photo of proof that you hold the role. The coordinator's details and the proof are encrypted, seen only by our team, and deleted 30 days after the decision.",
            'If you use the club feed: the posts you write for a club (with every edit), and the posts you mark Interested or save, and the clubs you hide.',
          ],
        },
      ];
    }
    if (section.heading === 'Biometric data (the live face check)') {
      return [
        section,
        {
          heading: 'The club feed',
          paragraphs: [
            'Verified college clubs post events and news in the Feed. Posts show the club, never who wrote them. Only our team can see who wrote a post, for safety and legal requests, and every such view is recorded.',
            'Club posts are checked like profile photos and against the club posting guidelines; some go to a moderator before they are shown. Posts and clubs can be reported; intimate images and impersonation are hidden at once.',
            'Other students see only how many people marked a post Interested, never who. Hiding a club affects only your own feed.',
            'If you hold club access, it ends when you graduate, are banned, delete your account, or after 12 months (we remind you 30 days before).',
          ],
        },
      ];
    }
    if (section.heading === 'How long we keep it') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            "Club posts: a deleted post is hidden at once and kept for [LEGAL_RETENTION_DAYS] days for legal requests, then erased with its photos, unless a legal hold applies. When you delete your account, the club posts you wrote stay as the club's posts, but the link to you is erased.",
          ],
        },
      ];
    }
    return [section];
  }),
};

/**
 * Phase 16 (profile v2 and interaction tracking; the default version, existing consents are
 * asked again at the next sign-in). Adds the new profile fields, and what we record about how
 * you use the deck (cards shown, likes and passes, profile opens, how long a profile was
 * looked at, chat milestones), why, how long, and how to turn it off. LEGAL REVIEW REQUIRED.
 * @type {PrivacyNotice}
 */
const V2026_12_DRAFT_3 = {
  version: '2026-12-draft-3',
  effectiveDate: '2026-12-22',
  status: 'draft',
  sections: V2026_12_DRAFT_2.sections.flatMap((section) => {
    if (section.heading === 'What we collect') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            'Profile details you choose to add: what you are looking for, relationship style (you choose who sees it), interests, prompt answers, drinking, smoking, workout, diet, languages, home state, height, course, and dealbreakers.',
            'How you use the deck: which cards were shown to you, your likes and passes, which profiles you opened, whether you viewed three or more photos, a rough time bucket (not exact seconds) for how long a profile was open, and when a chat reached a milestone (both of you replied, ten messages). We never record what you write in a chat.',
          ],
        },
      ];
    }
    if (section.heading === 'Why we use it') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            'We use deck activity to understand how the deck works and, later, to improve who we show you. Today it does not change your deck. Other students never see it.',
          ],
        },
      ];
    }
    if (section.heading === 'How long we keep it') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            'Deck activity: cards shown are kept for 60 days, other activity for 180 days, then erased. It is erased when you delete your account, and included in Download my data.',
          ],
        },
      ];
    }
    return [section];
  }),
};

/**
 * Phase 17 (personalised ranking, learning from swipes, the nightly model and ranking tests; the
 * default version, existing consents are asked again at the next sign-in). Replaces draft-3's
 * "today it does not change your deck" with what personalisation does, the controls, the
 * nightly model, the tests and the retention. LEGAL REVIEW REQUIRED.
 * @type {PrivacyNotice}
 */
const V2026_12_DRAFT_4 = {
  version: '2026-12-draft-4',
  effectiveDate: '2027-01-12',
  status: 'draft',
  sections: V2026_12_DRAFT_3.sections.flatMap((section) => {
    if (section.heading === 'Why we use it') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs.filter((p) => !p.includes('Today it does not change your deck')),
            'We use your profile and your deck activity to choose and order the cards you see. Other students never see your activity, your scores or why someone was shown to you.',
          ],
        },
        {
          heading: 'Personalising your deck',
          paragraphs: [
            'Your deck is ordered by what you and each person have in common (interests, what you are looking for, lifestyle, languages, relationship style), by what you like and pass, and by whether they are likely to like you back. It is not based on photos or faces, and never on religion, caste or skin tone.',
            'From your likes and passes we keep a small summary of which kinds of profiles you like more or less than usual. If you like almost everyone, each like counts for less. We use it only to order your deck. You can see it, in words, in Download my data.',
            'Every night a program trained on the likes, passes, matches and chats of many students can suggest people liked by students with similar taste ("people like you also liked"). It keeps a short list of numbers for each student that means nothing to a person, and is only used if it tests better than the simpler method.',
            'We test changes to the ranking by giving different groups of students slightly different settings for a few weeks, and comparing how many good conversations result. Which group you are in is in Download my data. A test never changes who can see you or what is blocked.',
            'Some cards are included because they are good matches outside your usual taste, so the deck does not become narrower over time. Reports, blocks, bans and hidden profiles always come first: safety always wins over ranking.',
            'You decide. In Settings → Privacy, "Personalise my deck" switches this off (your deck then uses only the filters and what you have in common, and we stop learning from you and leave you out of the nightly model), and "Reset my recommendations" erases what we have learned about you. Any card can show a short "Why this person?".',
            'To see how well Vouch works we keep daily totals and a monthly fairness report, in groups, never about one person. We check that new members and all genders are shown fairly; we never split by religion, caste, language, home state or diet.',
          ],
        },
      ];
    }
    if (section.heading === 'How long we keep it') {
      return [
        {
          ...section,
          paragraphs: [
            ...section.paragraphs,
            'What we learned about your taste is kept while your account is active (and reset when you ask, or after 180 days without activity) and erased when you delete your account, with your nightly-model numbers and your test group. A report you file is kept only as a count that you made a report, never about whom.',
          ],
        },
      ];
    }
    return [section];
  }),
};

/**
 * Phase 32 (ADR 0145): joining with a live face check instead of a college email (no phone). True
 * both before and after face sign-up is switched on: the face route is described as offered
 * "where Vouch offers it". Turning face sign-up on requires PRIVACY_NOTICE_VERSION to name this
 * version or a later one with these sections (`FACE_SIGNUP_NOTICES` in @vouch/contracts), so
 * every new face member has accepted it; existing members are asked again at their next sign-in
 * when the server's version changes (the usual rule). Not the default until the owner switches
 * it. LEGAL REVIEW REQUIRED (docs/legal/privacy-notice-face-signup-draft.md).
 * @type {PrivacyNotice}
 */
/**
 * Phase 32: the notice in use names the real operator (`operator.js`, the one place to change it)
 * instead of the bracketed placeholders older versions still show as written.
 * @param {NoticeSection[]} sections
 * @returns {NoticeSection[]}
 */
function withOperator(sections) {
  /** @param {string} text */
  const fill = (text) =>
    text
      .replaceAll(P.company, OPERATOR_LINE)
      .replaceAll(P.grievanceOfficer, OPERATOR.grievanceOfficer)
      .replaceAll(P.grievanceEmail, OPERATOR.email)
      .replaceAll(P.supportEmail, OPERATOR.email)
      .replaceAll('[LEGAL_RETENTION_DAYS]', String(OPERATOR.legalRetentionDays));
  return sections.map((section) => ({
    heading: fill(section.heading),
    paragraphs: section.paragraphs.map(fill),
  }));
}

/** @type {PrivacyNotice} */
const V2026_12_DRAFT_5 = {
  version: '2026-12-draft-5',
  effectiveDate: '2027-01-20',
  status: 'draft',
  sections: withOperator(
    V2026_12_DRAFT_4.sections.flatMap((section) => {
      if (section.heading === 'What we collect') {
        return [
          {
            ...section,
            paragraphs: [
              ...section.paragraphs,
              'If you do not have a college email, and where Vouch offers it, you can join with a live face check instead: any email address you use (checked with a code), a clear photo of your face (the reference photo), a short live face check, your date of birth, the college you say you attend and your expected graduation year. We do not ask for your mobile number to join this way. To stop one device being used to make many accounts, we count sign-ups from a one-way fingerprint of the app installation for 24 hours.',
            ],
          },
        ];
      }
      if (section.heading === 'Biometric data (the live face check)') {
        return [
          {
            ...section,
            paragraphs: [
              ...section.paragraphs,
              'If you join with a live face check, the check is part of joining, and we ask for a separate consent to process your face data before any photo or camera step. If you do not agree, you can join with a college email instead.',
              'Purpose: to check that you are a real, live person, that the person in the live check is the person in your reference photo, and that you have only one account, and to estimate your age range (an estimate only, not proof of age; you also tell us your date of birth). A face check does not show that you are a student, and we never say it does.',
              'Amazon Web Services (Mumbai) runs the live check, compares it with your reference photo, searches the face templates of other Vouch accounts, and estimates an age range from the live check. It does this only on our instructions, as our processor, and does not keep the video.',
              'Automated decision: if every check passes, including an estimated age range that starts at 18 or over, your account is switched on automatically. If any check cannot confirm you (for example the estimated age range starts under 18, no estimate could be made, or your face looks like another account’s), a trained moderator looks at it and decides. We never refuse an account automatically because of an age estimate. You can ask for a person to review any decision through the grievance contact below.',
              'The age estimate, the comparison scores and the reason an account was held for review are kept with the record of the check, seen only by our staff, never shown to other members, and deleted when your account is deleted, unless the account is banned or a legal hold applies.',
              'You can withdraw your face consent at any time in Settings. We then delete your face template, reference photo and any kept frame. An account that joined with a live face check then goes back to waiting until you verify again, or you can delete it. Deleting your account deletes all of your face data, unless the account is banned or a legal hold applies.',
            ],
          },
          {
            heading: 'Face-verified members and what others see',
            paragraphs: [
              'Members who joined with a college email or an approved student ID are verified students. Members who joined with a live face check are “Face verified”: they passed a live check that they are a real person with one account, and their estimated age range starts at 18 or over or a moderator reviewed them. It is not proof of their age, and it does not show that they are a student of a particular college. Their profile says “Face verified” and never shows a college, and they cannot use the parts of Vouch that are only for verified students until a moderator approves their student ID.',
              'Before you first see a face-verified member, we tell you, and you can choose “Only show verified students” at any time in Settings. With it on, you see only verified students, and only verified students see you.',
              'A face-verified member can upload a student ID later. A moderator compares it with the reference photo and confirms the college it shows; a correction to the chosen college is recorded.',
            ],
          },
        ];
      }
      if (section.heading === 'How long we keep it') {
        return [
          {
            ...section,
            paragraphs: [
              ...section.paragraphs,
              'Face sign-up: the face template and reference photo while your account exists; one frame of the live check, encrypted, until a moderator decides (30 days at most) or the template is saved; the age estimate, scores and review reason with the record of the check; the device sign-up count for 24 hours. All are deleted when your account is deleted, unless the account is banned or a legal hold applies.',
            ],
          },
        ];
      }
      if (section.heading === 'Age') {
        return [
          {
            ...section,
            paragraphs: section.paragraphs.map((p) =>
              p.replace(
                'Vouch is only for students aged 18 or over.',
                'Vouch is only for people aged 18 or over.',
              ),
            ),
          },
        ];
      }
      return [section];
    }),
  ),
};

/** Every published version, by version id. */
export const PRIVACY_NOTICES = Object.freeze(
  new Map([
    [V2026_11_DRAFT.version, V2026_11_DRAFT],
    [V2026_12_DRAFT.version, V2026_12_DRAFT],
    [V2026_12_DRAFT_2.version, V2026_12_DRAFT_2],
    [V2026_12_DRAFT_3.version, V2026_12_DRAFT_3],
    [V2026_12_DRAFT_4.version, V2026_12_DRAFT_4],
    [V2026_12_DRAFT_5.version, V2026_12_DRAFT_5],
  ]),
);

/**
 * The server's default version (PRIVACY_NOTICE_VERSION). Phase 32 (owner, 2026-12-30): the notice
 * in use must name the real operator and contain no placeholder, so 2026-12-draft-5 is the default.
 * Members who agreed to an older version are asked to agree again at their next sign-in.
 */
export const LATEST_PRIVACY_NOTICE = V2026_12_DRAFT_5.version;

/**
 * The notice for a version, or null when this build does not ship it (the app must be
 * updated): a student is only asked to agree to text they can read.
 * @param {string | null | undefined} version
 * @returns {PrivacyNotice | null}
 */
export function privacyNotice(version) {
  return (version ? PRIVACY_NOTICES.get(version) : undefined) ?? null;
}
