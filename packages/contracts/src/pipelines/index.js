// @ts-check
import { z } from 'zod';
import { AGE, Gender, ImageContentType, InterestedIn, MessageKind } from '../common/codes.js';
import { Message, ProfileCard } from '../common/entities.js';
import {
  Dealbreaker,
  Diet,
  Drinking,
  LookingFor,
  RelationshipStyle,
  Smoking,
  Workout,
} from '../catalogs/profile.js';
import { AppErrorCode } from '../common/errors.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';

/**
 * @typedef {object} PipelineDefinition
 * @property {string} name  `<owner>.<chain>`.
 * @property {string} owner  Module that owns the chain; others contribute steps.
 * @property {boolean} failClosed  When true, a failing or slow step fails the whole chain.
 * @property {number} stepTimeoutMs  Default per-step timeout.
 * @property {z.ZodType} input  What each step receives.
 * @property {z.ZodType} output  What each step returns.
 */

/** A candidate as discovery's filters and scorers see it (from `profiles.candidates_v`). */
export const Candidate = z.strictObject({
  userId: Uuidv7,
  collegeId: Uuidv7.optional().describe('Added in Phase 7 for deck diversification.'),
  gender: Gender,
  interestedIn: InterestedIn,
  age: z.int().min(AGE.MIN).max(AGE.MAX),
  minAge: z.int().min(AGE.MIN).max(AGE.MAX),
  maxAge: z.int().min(AGE.MIN).max(AGE.MAX),
  lastActiveAt: Timestamp,
  createdAt: Timestamp,
  approvedPhotos: z.int().min(0),
  onlyMyCollege: z
    .boolean()
    .optional()
    .describe(
      'Phase 15A, deprecated in Phase 24: kept equal to `collegeVisibility === my_college`.',
    ),
  // Phase 24 (ADR 0115): who this person wants to see, and who may see them.
  collegeFilter: z.enum(['my_college', 'all_colleges']).optional(),
  collegeVisibility: z.enum(['my_college', 'all_colleges']).optional(),
  // Phase 24 (ADR 0113): home cluster (from the verified college) and the chosen discovery
  // cluster (null = home).
  clusterId: Uuidv7.optional(),
  discoveryClusterId: Uuidv7.nullable().optional(),
  // Phase 17 (ADR 0059): the Profile v2 features, from `profiles.candidates_v`. All optional,
  // so older sources and tests that build a Candidate by hand stay valid.
  lookingFor: LookingFor.nullable().optional(),
  interests: z.array(z.int()).max(12).optional(),
  drinking: Drinking.nullable().optional(),
  smoking: Smoking.nullable().optional(),
  workout: Workout.nullable().optional(),
  diet: Diet.nullable().optional(),
  languages: z.array(z.int()).max(5).optional(),
  course: z.int().nullable().optional(),
  dealbreakers: z.array(Dealbreaker).max(3).optional(),
  relationshipStyle: RelationshipStyle.nullable().optional(),
  // Phase 30 (ADR 0139): the server's student status (absent = an older source: a student),
  // "Only show verified students" and whether the one-time notice about face accounts was seen.
  studentVerified: z.boolean().optional(),
  verifiedStudentsOnly: z.boolean().optional(),
  faceNoticeSeen: z.boolean().optional(),
});

/** Every v1 pipeline (extension point: other modules add steps without editing the owner). */
export const PIPELINES = Object.freeze(
  Object.fromEntries(
    /** @type {PipelineDefinition[]} */ ([
      {
        name: 'discovery.candidateFilters',
        owner: 'discovery',
        failClosed: false,
        stepTimeoutMs: 50,
        input: z.strictObject({ viewer: Candidate, candidates: z.array(Candidate).max(500) }),
        output: z.strictObject({
          candidates: z.array(Candidate).max(500),
          removed: z.array(
            z.strictObject({ userId: Uuidv7, reason: z.string().regex(/^[a-z_]+$/) }),
          ),
        }),
      },
      {
        name: 'discovery.scorers',
        owner: 'discovery',
        failClosed: false,
        stepTimeoutMs: 50,
        input: z.strictObject({ viewer: Candidate, candidate: Candidate }),
        output: z.strictObject({
          score: z.number().min(0).max(1),
          reason: z.string().max(100).describe('Logged at debug level to explain ordering.'),
        }),
      },
      {
        name: 'chat.messageFilters',
        owner: 'chat',
        failClosed: true,
        stepTimeoutMs: 50,
        input: z.strictObject({
          conversationId: Uuidv7,
          senderId: Uuidv7,
          recipientId: Uuidv7,
          kind: MessageKind,
          body: z.string(),
        }),
        output: z.discriminatedUnion('allow', [
          z.strictObject({ allow: z.literal(true), body: z.string() }),
          z.strictObject({
            allow: z.literal(false),
            code: AppErrorCode,
            reason: z
              .string()
              .max(200)
              .optional()
              .describe('Readable reason shown to the sender (Phase 9).'),
          }),
        ]),
      },
      {
        name: 'profiles.coverFaceCheck',
        owner: 'profiles',
        failClosed: true,
        stepTimeoutMs: 8000,
        input: z.strictObject({
          userId: Uuidv7,
          photoKey: z.string().min(1).max(300),
        }),
        output: z.strictObject({
          result: z
            .enum(['match', 'no_match', 'no_template'])
            .describe(
              'Phase 20 (ADR 0081): the photo shows the account’s own verified face, shows ' +
                'another face or no clear face, or the account has no verified face yet.',
            ),
        }),
      },
      {
        name: 'safety.contentChecks',
        owner: 'safety',
        failClosed: true,
        stepTimeoutMs: 5000,
        input: z.strictObject({
          userId: Uuidv7,
          kind: z.enum(['photo']),
          purpose: z
            .enum(['profile_photo', 'post_image', 'club_logo', 'club_cover'])
            .optional()
            .describe('Phase 15B (ADR 0040): the same rules for every purpose; absent = profile.'),
          objectKey: z.string().min(1).max(300),
          contentType: ImageContentType,
          image: z
            .instanceof(Uint8Array)
            .optional()
            .describe(
              'The processed image bytes (Phase 7): providers cannot read private storage.',
            ),
        }),
        output: z.strictObject({
          verdict: z.enum(['approve', 'reject', 'review']),
          reasons: z.array(z.string().max(100)).max(20),
          provider: z.string().min(1).max(40),
        }),
      },
      {
        name: 'safety.reportEvidence',
        owner: 'safety',
        failClosed: true,
        stepTimeoutMs: 2000,
        input: z.strictObject({
          reporterId: Uuidv7,
          targetId: Uuidv7,
          context: z.enum(['profile', 'chat']),
          conversationId: Uuidv7.nullable(),
        }),
        output: z
          .strictObject({
            messages: z.array(Message).max(20),
            refuse: z.enum(['NOT_A_MEMBER']).nullable(),
          })
          .describe(
            'Phase 10: chat contributes the last 20 messages of a chat report, or refuses ' +
              'when the reporter and target are not that conversation’s members.',
          ),
      },
      {
        // Phase 15B (ADR 0041): the module that owns a post or club gives the evidence of a
        // content report. A sibling of safety.reportEvidence, so that one is unchanged.
        name: 'safety.contentEvidence',
        owner: 'safety',
        failClosed: true,
        stepTimeoutMs: 2000,
        input: z.strictObject({
          reporterId: Uuidv7,
          targetType: z.enum(['post', 'club', 'event']),
          targetRef: Uuidv7,
          photoIndexes: z.array(z.int().min(0).max(5)).max(6),
        }),
        output: z.strictObject({
          snapshot: z.record(z.string(), z.unknown()),
          imageIds: z.array(Uuidv7).max(6),
          refuse: z.enum(['NOT_FOUND']).nullable(),
        }),
      },
      {
        // Phase 15B (ADR 0041): "disable first", restore and remove for posts and clubs, applied
        // by the owning module; safety never depends on it.
        name: 'safety.contentAction',
        owner: 'safety',
        failClosed: true,
        stepTimeoutMs: 5000,
        input: z.strictObject({
          action: z.enum(['disable', 'restore', 'remove']),
          targetType: z.enum(['post', 'club', 'event']),
          targetRef: Uuidv7,
          imageIds: z.array(Uuidv7).max(6),
          reportId: Uuidv7,
          reason: z.string().max(500).nullable(),
        }),
        output: z.strictObject({ applied: z.boolean() }),
      },
      {
        name: 'profiles.cardFields',
        owner: 'profiles',
        failClosed: false,
        stepTimeoutMs: 50,
        input: ProfileCard,
        output: ProfileCard,
      },
    ]).map((pipeline) => [pipeline.name, Object.freeze(pipeline)]),
  ),
);
