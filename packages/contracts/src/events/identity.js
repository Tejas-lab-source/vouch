// @ts-check
import { z } from 'zod';
import { IsoDate, PublicUserId, Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

export const userCreated = defineEvent({
  name: 'user.created.v1',
  producer: 'identity',
  description: 'A verified user signed up. Profiles creates the empty profile.',
  payload: z.strictObject({
    userId: Uuidv7,
    publicId: PublicUserId,
    collegeId: Uuidv7,
    clusterId: Uuidv7,
    birthDate: IsoDate.describe('Copied into profiles for age filtering.'),
    status: z.enum(['pending', 'pending_review', 'active']),
    createdAt: Timestamp,
    verificationMethod: z
      .enum(['college_email', 'id_card'])
      .optional()
      .describe('Phase 15A: how the student proved enrolment.'),
  }),
});

export const userSignedIn = defineEvent({
  name: 'user.signed_in.v1',
  producer: 'identity',
  description:
    'Phase 15A (ADR 0031): a sign-in completed. With `newDevice`, identity emails a login ' +
    'alert and notifications pushes to the other devices. No IP, location or email here.',
  payload: z.strictObject({
    userId: Uuidv7,
    deviceId: Uuidv7,
    platform: z.enum(['ios', 'android', 'web']),
    appVersion: z.string().max(40).nullable(),
    newDevice: z.boolean(),
    revokedSessions: z.int().min(0),
    signedInAt: Timestamp,
  }),
});

export const userGraduationChanged = defineEvent({
  name: 'user.graduation_changed.v1',
  producer: 'identity',
  description:
    'Phase 15A (ADR 0038): a college-email account’s graduation state changed. `lapsed`: ' +
    'profiles hides the profile and notifications reminds; `ok`: re-verified, profiles shows it ' +
    'again; `due_soon`: notifications reminds.',
  payload: z.strictObject({
    userId: Uuidv7,
    status: z.enum(['ok', 'due_soon', 'lapsed']),
    gradYear: z.int().min(2000).max(2100).nullable(),
    changedAt: Timestamp,
  }),
});

export const userDeleted = defineEvent({
  name: 'user.deleted.v1',
  producer: 'identity',
  description: 'The user deleted their account. Every module erases or anonymises its data.',
  payload: z.strictObject({ userId: Uuidv7, deletedAt: Timestamp, eraseBy: Timestamp }),
});

export const identityEvents = [userCreated, userDeleted, userSignedIn, userGraduationChanged];
