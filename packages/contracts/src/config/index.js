// @ts-check
import { z } from 'zod';
import { AGE, MAX_UPLOAD_BYTES, MESSAGE_BODY, Platform } from '../common/codes.js';
import { SemVer } from '../common/headers.js';
import { CollegeId, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';

/** Feature flag key, as stored in `platform.feature_flags.key`. */
export const FlagKey = z.string().regex(/^[a-z][a-z0-9_.-]{0,99}$/);

/**
 * One targeting rule. A flag is on for a user when it is enabled and every rule matches.
 * `killSwitch` forces the flag off for everyone. New rule types are additive.
 */
export const FlagRule = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('campus'), collegeIds: z.array(CollegeId).min(1) }),
  z.strictObject({
    type: z.literal('cohort'),
    cohorts: z.array(z.string().regex(/^[a-z0-9_-]{1,40}$/)).min(1),
  }),
  z.strictObject({ type: z.literal('percentage'), percent: z.number().min(0).max(100) }),
  z.strictObject({ type: z.literal('platform'), platforms: z.array(Platform).min(1) }),
  z.strictObject({ type: z.literal('minAppVersion'), version: SemVer }),
  z.strictObject({ type: z.literal('killSwitch') }),
  // Phase 15B (owner decision D1): named test accounts, by public id (e.g. the club feed in
  // production before launch). Changed at runtime; no redeploy.
  z.strictObject({ type: z.literal('users'), publicIds: z.array(PublicUserId).min(1).max(500) }),
]);

/** A flag with its rules, as managed in the admin API. */
export const Flag = z.strictObject({
  key: FlagKey,
  enabled: z.boolean(),
  rules: z.array(FlagRule).max(20),
  updatedAt: Timestamp,
});

/** Limits clients use to validate input before sending it. */
export const ClientLimits = z.strictObject({
  minPhotos: z.int().min(1),
  maxPhotos: z.int().min(1),
  maxUploadBytes: z.int().max(MAX_UPLOAD_BYTES),
  messageMaxLength: z.int().max(MESSAGE_BODY.MAX),
  bioMaxLength: z.int().min(1),
  minAge: z.int().min(AGE.MIN),
  maxAge: z.int().max(AGE.MAX),
});

/** `GET /v1/config`: everything a client needs at start-up and on `config.changed`. */
export const ConfigResponse = z.strictObject({
  minSupportedVersion: SemVer.describe('Older builds must update (APP_VERSION_UNSUPPORTED).'),
  latestVersion: SemVer,
  privacyNoticeVersion: z.string().min(1).max(40),
  supportEmail: z
    .email()
    .describe('Where students contact support (from SUPPORT_EMAIL); shown on the help pages.'),
  flags: z.record(FlagKey, z.boolean()).describe('Flags evaluated for this caller.'),
  college: z
    .strictObject({ id: CollegeId, name: z.string().min(1).max(200), clusterId: Uuidv7 })
    .nullable()
    .describe('The signed-in user’s college; null when signed out.'),
  limits: ClientLimits,
  discovery: z
    .strictObject({
      homeClusterName: z.string().min(1).max(120).nullable(),
      clusterSwitchesPerDay: z.int().min(1).max(100),
    })
    .optional()
    .describe(
      'Phase 24 (ADR 0113): the caller’s home campus cluster and the daily limit on switching the ' +
        'discovery cluster. Never a count of people.',
    ),
  opening: z
    .strictObject({
      opensAt: z.iso.datetime({ offset: true }).describe('When the college opens (future).'),
    })
    .nullable()
    .optional()
    .describe(
      'Phase 33, Stage 6: while the signed-in user’s college has not opened yet, its opening date ' +
        '(set by an admin). Until then Discover and swiping answer FEATURE_DISABLED with reason ' +
        '`not_open_yet`; signing up and editing the profile work. null or absent: open.',
    ),
  gossipName: z
    .string()
    .min(1)
    .max(30)
    .optional()
    .describe('Phase 19: what the apps call Gossip (GOSSIP_DISPLAY_NAME). The name may change.'),
  faceSignup: z
    .strictObject({
      phoneRequired: z
        .boolean()
        .describe('Whether the face sign-up starts by verifying a phone by SMS.'),
    })
    .optional()
    .describe(
      'Phase 31 (ADR 0144): how the face sign-up runs (FACE_SIGNUP_PHONE_REQUIRED). With ' +
        '`phoneRequired: false` the apps skip the phone steps and start at the email. Whether ' +
        'face sign-up is open at all is the `auth.face_signup.v1` flag.',
    ),
  sectionTypes: z.array(z.string()).describe('Registered profile section types (empty in v1).'),
  colleges: z
    .array(
      z.strictObject({
        id: CollegeId,
        name: z.string().min(1).max(200),
        shortName: z.string().min(1).max(40).nullable(),
      }),
    )
    .max(1000)
    .optional()
    .describe(
      'Phase 15A: the active colleges, for the Path 2 sign-up (students without a college email ' +
        'choose theirs). Public information. Sent only to signed-out callers.',
    ),
});
