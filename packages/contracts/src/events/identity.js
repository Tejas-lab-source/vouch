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
      .enum(['college_email', 'id_card', 'face'])
      .optional()
      .describe(
        'Phase 15A: how the student proved enrolment. Phase 30 (ADR 0139): `face` = phone + live ' +
          'face check, not a verified student until a student ID is approved.',
      ),
    firstName: z
      .string()
      .min(1)
      .max(50)
      .optional()
      .describe('Phase 24 (ADR 0119): the name from sign-up; profiles stores it. Never logged.'),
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

export const userBiometricWithdrawn = defineEvent({
  name: 'user.biometric_withdrawn.v1',
  producer: 'identity',
  description:
    'Phase 15A (ADR 0032): the student withdrew the biometric consent. Safety deletes the face ' +
    'template, reference photo and face checks (unless a legal hold applies). `reverify`: a ' +
    'student-ID account went back to pending review; profiles hides it until it is verified.',
  payload: z.strictObject({ userId: Uuidv7, reverify: z.boolean(), withdrawnAt: Timestamp }),
});

export const userRadarConsentWithdrawn = defineEvent({
  name: 'user.radar_consent_withdrawn.v1',
  producer: 'identity',
  description:
    'Phase 18 (ADR 0070): the student withdrew the Radar consent. Radar ends the session and ' +
    'deletes the position, the private zones and the settings.',
  payload: z.strictObject({ userId: Uuidv7, withdrawnAt: Timestamp }),
});

export const userGossipConsentWithdrawn = defineEvent({
  name: 'user.gossip_consent_withdrawn.v1',
  producer: 'identity',
  description:
    'Phase 19 (ADR 0072): the student withdrew the Gossip consent. Gossip hides and deletes ' +
    'their posts (except posts under a legal hold) and reactions.',
  payload: z.strictObject({ userId: Uuidv7, withdrawnAt: Timestamp }),
});

export const userErasureDeferred = defineEvent({
  name: 'user.erasure_deferred.v1',
  producer: 'identity',
  description:
    'Phase 15A (ADR 0036): an account under a legal hold was deleted. It is signed out and ' +
    'profiles hides it now; `user.deleted.v1` follows when the last hold is released.',
  payload: z.strictObject({ userId: Uuidv7, deletedAt: Timestamp }),
});

export const identityEvents = [
  userCreated,
  userDeleted,
  userSignedIn,
  userGraduationChanged,
  userBiometricWithdrawn,
  userRadarConsentWithdrawn,
  userGossipConsentWithdrawn,
  userErasureDeferred,
];
