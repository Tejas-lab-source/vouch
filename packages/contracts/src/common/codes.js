// @ts-check
import { z } from 'zod';

/**
 * Gender codes, stored as `smallint` in `profiles.profiles.gender` and `interested_in`.
 * New codes are additive; existing codes never change meaning.
 */
export const GENDER = Object.freeze({ WOMAN: 0, MAN: 1, NON_BINARY: 2 });

export const Gender = z
  .literal([GENDER.WOMAN, GENDER.MAN, GENDER.NON_BINARY])
  .describe('0 = woman, 1 = man, 2 = non-binary.');

/**
 * The genders a user wants to see ("interests" in roadmap Phase 6). A non-empty set:
 * no duplicates, at most one entry per gender code.
 */
export const InterestedIn = z
  .array(Gender)
  .min(1)
  .max(3)
  .refine((codes) => new Set(codes).size === codes.length, 'interestedIn must not repeat a code')
  .describe('Non-empty set of gender codes the user wants to see.');

/** Client platforms. */
export const Platform = z.enum(['ios', 'android', 'web']);

/** Message kinds. Additive: later features add kinds without a migration. */
export const MessageKind = z.enum(['text', 'game', 'meet']);

/** Report reasons shown in the report sheet. */
export const ReportReason = z.enum([
  'fake_profile',
  'harassment',
  'inappropriate_content',
  'underage',
  'spam',
  'other',
]);

/** Where a report was made from. */
/**
 * Phase 15A (ADR 0033): the full report category set. A report sends one of these as `reason`
 * (`ReportReason` values stay valid). Responses keep `reason` in the Phase 10 set (each new
 * category maps to its closest old reason) and add `category`.
 */
export const ReportCategory = z.enum([
  'fake_profile',
  'harassment',
  'inappropriate_content',
  'underage',
  'spam',
  'other',
  'threat',
  'blackmail_extortion',
  'sexual_content',
  'nudity',
  'intimate_image',
  'suspected_minor',
  'impersonation',
]);

/** How fast a report must be handled (ADR 0033). */
/**
 * Phase 15B (ADR 0041, owner decision D3): what a club post or club can be reported for. The
 * user-report categories plus `scam` (a fake event or fee). `ReportCategory` is unchanged.
 */
export const ContentReportCategory = z.enum([
  'fake_profile',
  'harassment',
  'inappropriate_content',
  'underage',
  'spam',
  'other',
  'threat',
  'blackmail_extortion',
  'sexual_content',
  'nudity',
  'intimate_image',
  'suspected_minor',
  'impersonation',
  'scam',
]);

/** Phase 15B: what a content report targets. */
export const ContentTargetType = z.enum(['post', 'club', 'event']);

export const ReportPriority = z.enum(['ncii', 'urgent', 'priority', 'standard']);

/** `radar` (Phase 18): a report from a Radar card; it never carries a position. */
export const ReportContext = z.enum(['profile', 'chat', 'radar', 'event']);

/** Image types accepted for photo uploads. */
export const ImageContentType = z.enum(['image/jpeg', 'image/png', 'image/webp']);

/** Maximum photo upload size: 10 MB. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Phase 30 (ADR 0142): the first app version that understands face-verified accounts (the
 * "Face verified" badge, no college chip). Face sign-up is available only while
 * `APP_MIN_SUPPORTED_VERSION` is at least this, so older apps are asked to update first.
 */
export const FACE_SIGNUP_MIN_APP_VERSION = '1.1.0';

/**
 * Phase 32 (ADR 0145): the privacy-notice versions that describe joining with a live face check
 * (face data, purpose, AWS as processor, the automated decision and manual review, retention,
 * withdrawal and deletion). Face sign-up is available only while PRIVACY_NOTICE_VERSION is one
 * of these, so every new face member has accepted that text. Each must ship in @vouch/i18n.
 */
export const FACE_SIGNUP_NOTICES = Object.freeze(['2026-12-draft-5']);

/** Age bounds for preferences (users themselves must be 18+). */
export const AGE = Object.freeze({ MIN: 18, MAX: 99 });

/** Message body length limits for `text` messages. */
export const MESSAGE_BODY = Object.freeze({ MIN: 1, MAX: 1000 });
