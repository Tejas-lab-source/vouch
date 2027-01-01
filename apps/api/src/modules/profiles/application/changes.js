// @ts-check
import { AGE, profileUpdated } from '@vouch/contracts';
import { ageOn, missingRequirements, nextStatus } from '../domain/profile.js';

/**
 * @typedef {'name' | 'gender' | 'interestedIn' | 'bio' | 'ageRange' | 'photos' | 'sections' | 'status' | 'onlyMyCollege' | 'lookingFor' | 'relationshipStyle' | 'interests' | 'lifestyle' | 'languages' | 'homeState' | 'heightCm' | 'course' | 'dealbreakers' | 'onboarding' | 'privacy' | 'discoveryCluster' | 'collegeFilter' | 'collegeVisibility'} ChangedField
 */

/** The type of the prompts section (ADR 0050). */
const PROMPTS = 'prompts';

/**
 * How many prompts a person answered, from their `prompts` section.
 * @param {readonly import('../ports.js').SectionRecord[]} sections
 */
export function promptCountOf(sections) {
  const entry = sections.find((s) => s.type === PROMPTS);
  const items = /** @type {{ items?: unknown[] } | null} */ (entry?.data)?.items;
  return Array.isArray(items) ? items.length : 0;
}

/**
 * What a profile still needs, read inside the caller's transaction.
 * @param {import('../ports.js').ProfilesStores} stores
 * @param {import('../ports.js').ProfileRecord} profile
 */
export async function requirementsOf(stores, profile) {
  const [photos, sections] = await Promise.all([
    stores.photos.listForUser(profile.userId),
    stores.sections.listForUser(profile.userId),
  ]);
  const approved = photos.filter((p) => p.status === 'approved').length;
  return missingRequirements(profile, approved, promptCountOf(sections));
}

/**
 * Phase 33 (`onboarding.simple.v1`): what still blocks FINISHING onboarding. Photos that are
 * still being checked count towards the two, so setup never waits for moderation; the profile's
 * status (who can see it) still uses `requirementsOf`, which counts approved photos only.
 * `mainPhotoFaces` says when the automatic check found no face, or more than one, on the main
 * photo. It is a tip only and never blocks: the privacy notice promises that profile photos do
 * not have to show a face (making it required needs a notice change first; PROGRESS, Phase 33).
 * @param {import('../ports.js').ProfilesStores} stores
 * @param {import('../ports.js').ProfileRecord} profile
 * @returns {Promise<{ missing: string[], mainPhotoFaces: 'none' | 'many' | null }>}
 */
export async function onboardingRequirementsOf(stores, profile) {
  const [photos, sections] = await Promise.all([
    stores.photos.listForUser(profile.userId),
    stores.sections.listForUser(profile.userId),
  ]);
  const live = photos.filter((p) => p.status === 'approved' || p.status === 'pending');
  const main = live.toSorted((a, b) => a.position - b.position)[0];
  const faces = main?.status === 'approved' ? (main.faceCount ?? null) : null;
  const mainPhotoFaces = faces === null || faces === 1 ? null : faces === 0 ? 'none' : 'many';
  const missing = /** @type {string[]} */ (
    missingRequirements(profile, live.length, promptCountOf(sections))
  );
  return { missing, mainPhotoFaces };
}

/**
 * A transaction that can save profile changes and emit events: a unit of work in use cases, or
 * an event consumer's transaction.
 * @typedef {object} ChangeScope
 * @property {import('../ports.js').ProfilesStores} stores
 * @property {(event: import('@vouch/contracts').EventDefinition, payload: unknown) => Promise<number>} emit
 */

/**
 * Applies a change to a locked profile: recomputes completeness and status, saves, and emits
 * `profile.updated.v1` in the same transaction. Every profile change goes through here.
 * @param {ChangeScope} scope
 * @param {import('../ports.js').ProfileRecord} profile  The locked row, with edits applied.
 * @param {ChangedField[]} changed
 * @param {Date} at
 * @returns {Promise<import('../ports.js').ProfileRecord>}
 */
export async function applyChange({ stores, emit }, profile, changed, at) {
  let status = nextStatus(profile.status, await requirementsOf(stores, profile));
  // Phase 24 (non-negotiable rule 2): never active under 18, whatever the signup checked.
  if (
    status === 'active' &&
    typeof profile.birthDate === 'string' &&
    ageOn(profile.birthDate, at) < AGE.MIN
  ) {
    status = 'pending';
  }
  /** @type {import('../ports.js').ProfileRecord} */
  let next = { ...profile, status };
  await stores.profiles.update(profile.userId, next, at);
  // Phase 24 (ADR 0118, D12): the first time a profile becomes active it is activated (the
  // one-time success screen is due). Activation does NOT finish onboarding: the summary step
  // still asks the required privacy and search choices, and `profile.onboarded.v1` is emitted
  // only there. A status change already queues the deck build (`profile.updated.v1`).
  if (status === 'active' && !profile.activatedAt && stores.profiles.markActivated) {
    if (await stores.profiles.markActivated(profile.userId, at)) {
      next = { ...next, activatedAt: at };
    }
  }
  const fields = status === profile.status ? changed : [...new Set([...changed, 'status'])];
  await emit(profileUpdated, {
    userId: profile.userId,
    status,
    changed: /** @type {ChangedField[]} */ (fields),
    updatedAt: at.toISOString(),
  });
  return next;
}
