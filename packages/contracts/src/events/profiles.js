// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';
import { defineEvent } from './envelope.js';

export const profileUpdated = defineEvent({
  name: 'profile.updated.v1',
  producer: 'profiles',
  description: 'A profile changed. Discovery refreshes eligibility and caches.',
  payload: z.strictObject({
    userId: Uuidv7,
    status: z.enum(['pending', 'active', 'hidden']),
    changed: z
      .array(
        z.enum([
          'name',
          'gender',
          'interestedIn',
          'bio',
          'ageRange',
          'photos',
          'sections',
          'status',
          'onlyMyCollege',
          // Phase 16 (additive): Profile v2 fields. The event never carries the values.
          'lookingFor',
          'relationshipStyle',
          'interests',
          'lifestyle',
          'languages',
          'homeState',
          'heightCm',
          'course',
          'dealbreakers',
          'onboarding',
          // Phase 20 (additive): visibility mode, preview fields or cover photo changed.
          'privacy',
          // Phase 24 (additive, ADRs 0113, 0115): discovery settings.
          'discoveryCluster',
          'collegeFilter',
          'collegeVisibility',
        ]),
      )
      .min(1),
    updatedAt: Timestamp,
  }),
});

export const profilePrivacyChanged = defineEvent({
  name: 'profile.privacy_changed.v1',
  producer: 'profiles',
  description:
    'Phase 20 (ADR 0080): a profile’s visibility mode, preview fields or cover photo changed. ' +
    'Consumers refresh caches, discovery and radar; the move job relocates photos. Never ' +
    'carries field names or photo keys.',
  payload: z.strictObject({
    userId: Uuidv7,
    mode: z.enum(['public', 'private']),
    previousMode: z.enum(['public', 'private']).nullable(),
    change: z
      .array(z.enum(['mode', 'fields', 'cover', 'cover_missing']))
      .min(1)
      .describe('`cover_missing`: a private profile has no eligible cover and is hidden.'),
    changedAt: Timestamp,
  }),
});

export const profileOnboarded = defineEvent({
  name: 'profile.onboarded.v1',
  producer: 'profiles',
  description:
    'Phase 16 (ADR 0053): the person finished onboarding on the server. Discovery builds the ' +
    'first deck so it is ready before the student reaches Discover.',
  payload: z.strictObject({ userId: Uuidv7, completedAt: Timestamp }),
});

/** `profile.text_flagged.v1`: a scan rule matched profile text (saved, never blocked). */
export const profileTextFlagged = defineEvent({
  name: 'profile.text_flagged.v1',
  producer: 'profiles',
  description:
    'Phase 16 (ADR 0050): a versioned scan rule matched a bio or prompt answer. The text was ' +
    'saved; safety opens a review item. Carries the text that matched, for the moderator.',
  payload: z.strictObject({
    userId: Uuidv7,
    field: z.enum(['bio', 'prompt']),
    ruleId: z.string().regex(/^[a-z][a-z_]{1,39}$/),
    ruleVersion: z.int().min(1),
    severity: z.enum(['review', 'priority']),
    text: z.string().max(500),
    flaggedAt: Timestamp,
  }),
});

export const discoverySettingsChanged = defineEvent({
  name: 'discovery.settings_changed.v1',
  producer: 'profiles',
  description:
    'Phase 24 (ADRs 0113, 0114): a student changed their discovery cluster, college filter or ' +
    'college visibility (or a change was made for them). Ids, the new settings version and the ' +
    'field names only; never the clusters or colleges.',
  payload: z.strictObject({
    userId: Uuidv7,
    version: z.int().min(0),
    changed: z
      .array(
        z.enum([
          'discoveryCluster',
          'collegeFilter',
          'collegeVisibility',
          // Phase 30 (ADR 0139): "Only show verified students" or the face-account notice.
          'verifiedStudents',
        ]),
      )
      .min(1),
    changedAt: Timestamp,
  }),
});

export const profilesEvents = [
  profileUpdated,
  profileOnboarded,
  profileTextFlagged,
  profilePrivacyChanged,
  discoverySettingsChanged,
];
