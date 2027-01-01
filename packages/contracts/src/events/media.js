// @ts-check
import { z } from 'zod';
import { ImageContentType } from '../common/codes.js';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

const ObjectKey = z.string().min(1).max(300);

/**
 * Phase 15B (ADR 0040): what the upload is for. Absent means a profile photo, so old payloads
 * and consumers are unchanged; profiles ignores every other purpose. Phase 23 follow-up (additive):
 * `event_cover`, which only events consumes. Phase 26 follow-up (additive): `club_cover`, which
 * only clubs consumes. Private documents are never emitted.
 */
const Purpose = z
  .enum(['profile_photo', 'post_image', 'club_logo', 'club_cover', 'club_proof', 'event_cover'])
  .optional()
  .describe('Absent = profile_photo.');

export const photoUploaded = defineEvent({
  name: 'photo.uploaded.v1',
  producer: 'media',
  description: 'The client confirmed an upload. The media worker processes and moderates it.',
  payload: z.strictObject({
    uploadId: Uuidv7,
    userId: Uuidv7,
    rawKey: ObjectKey,
    contentType: ImageContentType,
    confirmedAt: Timestamp,
    purpose: Purpose,
  }),
});

export const photoApproved = defineEvent({
  name: 'photo.approved.v1',
  producer: 'media',
  description: 'A processed photo passed moderation and is now visible.',
  payload: z.strictObject({
    photoId: Uuidv7,
    uploadId: Uuidv7,
    userId: Uuidv7,
    keys: z.strictObject({ w400: ObjectKey, w1080: ObjectKey }),
    approvedAt: Timestamp,
    purpose: Purpose,
    faces: z
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe(
        'Phase 33: faces the automatic check found (profile photos); absent when not counted.',
      ),
    meta: z
      .strictObject({
        width: z.int().min(1).max(20000),
        height: z.int().min(1).max(20000),
        color: z.string().regex(/^#[0-9a-f]{6}$/),
      })
      .optional()
      .describe('Phase 25 (ADR 0127): size and dominant colour of the 1080 variant.'),
  }),
});

export const photoRejected = defineEvent({
  name: 'photo.rejected.v1',
  producer: 'media',
  description: 'A photo failed validation or moderation. Safety counts repeat offences.',
  payload: z.strictObject({
    photoId: Uuidv7.nullable().describe('Null when the upload failed before a photo existed.'),
    uploadId: Uuidv7,
    userId: Uuidv7,
    reason: z.enum(['not_an_image', 'too_large', 'moderation', 'processing_failed']),
    rejectedAt: Timestamp,
    purpose: Purpose,
  }),
});

export const mediaEvents = [photoUploaded, photoApproved, photoRejected];
