// @ts-check
import { checkProfileText } from '../domain/text.js';
import {
  discoverySettingsChanged,
  profileOnboarded,
  profileTextFlagged,
  PROMPTS_SECTION,
  ServiceError,
} from '@vouch/contracts';
import { invalidDealbreakers, mergeAgeRange } from '../domain/profile.js';
import { applyChange, onboardingRequirementsOf, requirementsOf } from './changes.js';
import { signedLookup } from './signing.js';
import { ownProfileView } from './views.js';

/** The onboarding step of the first screen of each requirement (ADR 0053). */
const STEP_OF_REQUIREMENT = Object.freeze(
  /** @type {Record<string, number>} */ ({
    name: 1,
    gender: 1,
    interestedIn: 2,
    lookingFor: 4,
    photos: 5,
    bio: 6,
    interests: 7,
    prompts: 8,
    // Phase 20: the choice is made on the last screen (the summary), so the step count is unchanged.
    privacy: 12,
  }),
);
/** `done`: the last step. */
export const ONBOARDING_DONE = 12;

/** Phase 33 (`onboarding.simple.v1`): "who to meet" and "looking for" share the second screen. */
const SIMPLE_STEP_OF_REQUIREMENT = Object.freeze({ ...STEP_OF_REQUIREMENT, lookingFor: 2 });

/**
 * Phase 33: puts a locked profile on the simple rules (bio and prompts optional). Set once and
 * never cleared, so switching the flag off never makes the profile inactive. A profile that has
 * finished onboarding is re-checked at once (it may go live now).
 * @param {import('./changes.js').ChangeScope} scope
 * @param {import('../ports.js').ProfileRecord} profile
 * @param {Date} at
 * @returns {Promise<{ profile: import('../ports.js').ProfileRecord, changed: boolean }>}
 */
export async function adoptSimpleRules(scope, profile, at) {
  if (profile.simpleRulesAt || !scope.stores.profiles.setSimpleRules) {
    return { profile, changed: false };
  }
  await scope.stores.profiles.setSimpleRules(profile.userId, at);
  const next = { ...profile, simpleRulesAt: at };
  if (!next.onboardingCompletedAt && !next.hiddenReasons?.includes('profile_upgrade')) {
    return { profile: next, changed: false };
  }
  const saved = await applyChange(scope, next, ['onboarding'], at);
  return { profile: saved, changed: saved.status !== profile.status };
}

/**
 * The text of a bio or prompt answer: links and phone numbers are refused with a readable
 * error; scan-rule hits are returned for a safety review (the text is still saved).
 * @param {string} text
 * @param {'bio' | 'prompt'} field
 */
export function screenProfileText(text, field) {
  const { errors, review } = checkProfileText(text);
  if (errors.length > 0) {
    throw new ServiceError('PROFILE_TEXT_REJECTED', { details: { field, reasons: errors } });
  }
  return review;
}

/** @param {Date | string} value */
const isoDate = (value) =>
  typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);

/**
 * The profile use cases behind `/v1/me/profile` and `/v1/me/photos`, plus `createEmptyProfile`.
 * @param {import('../ports.js').ProfilesDeps} deps
 */
export function makeProfileUseCases(deps) {
  const { useCase, uow, read, identity, media, cards, sections: registry, clock } = deps;

  /** @param {string} userId */
  const privacyOn = async (userId) =>
    deps.flags
      ? deps.flags.isEnabledOr('profile.privacy.v1', { userId }, deps.privacyDefault ?? false)
      : (deps.privacyDefault ?? false);

  /** Phase 33: the simpler onboarding (photos being checked do not block setup). @param {string} userId */
  const simpleOnboarding = async (userId) =>
    deps.flags ? deps.flags.isEnabledOr('onboarding.simple.v1', { userId }, false) : false;

  /**
   * What blocks onboarding: with `onboarding.simple.v1` photos still being checked count.
   * @param {import('../ports.js').ProfilesStores} stores
   * @param {import('../ports.js').ProfileRecord} profile
   * @param {boolean} simple
   */
  const onboardingMissing = async (stores, profile, simple) =>
    simple
      ? onboardingRequirementsOf(stores, profile)
      : { missing: await requirementsOf(stores, profile), mainPhotoFaces: null };

  /**
   * Creates the empty profile if it does not exist yet (idempotent). Used by the
   * `user.created.v1` consumer, and by the first read in case that event is still in flight.
   * @param {import('../ports.js').ProfilesStores} stores
   * @param {{ userId: string, collegeId: string, clusterId: string, birthDate: string, name?: string | null }} user
   */
  const createEmptyProfile = async (stores, user) =>
    stores.profiles.insertIfMissing({
      ...user,
      at: clock.now(),
      // Phase 20 (ADR 0086): while the privacy flag is off nobody can choose, so a new profile
      // is public. With it on the mode stays empty and the person must choose in onboarding.
      visibilityMode: (await privacyOn(user.userId)) ? null : 'public',
    });

  /**
   * The profile of an existing user, creating it from identity if needed.
   * @param {string} userId
   */
  async function ensureProfile(userId) {
    const existing = await read((stores) => stores.profiles.find(userId));
    if (existing) return;
    const user = await identity.getUser(userId);
    if (!user) throw new ServiceError('NOT_FOUND');
    await uow.run(async ({ stores }) => {
      const [college] = await stores.colleges.byIds([user.collegeId]);
      if (!college) throw new Error(`college ${user.collegeId} is not active`);
      await createEmptyProfile(stores, {
        userId,
        collegeId: user.collegeId,
        clusterId: college.clusterId,
        birthDate: isoDate(user.birthDate),
      });
    });
  }

  /** @param {string} userId */
  async function ownView(userId) {
    const [user, graduation] = await Promise.all([
      identity.getUser(userId),
      identity.graduationOf ? identity.graduationOf(userId) : null,
    ]);
    // One snapshot: the profile status and its photos are read together (a photo approval that
    // commits between the statements would otherwise show approved photos on a pending profile).
    const data = await read(
      async (stores) => ({
        profile: await stores.profiles.find(userId),
        photos: await stores.photos.listForUser(userId),
        sections: await stores.sections.listForUser(userId),
      }),
      { snapshot: true },
    );
    if (!user || !data.profile) throw new ServiceError('NOT_FOUND');
    return ownProfileView({
      profile: data.profile,
      publicId: user.publicId,
      photos: data.photos,
      sections: data.sections,
      url: media.photoUrl,
      now: clock.now(),
      graduation,
      signedUrl: await signedLookup(media, data.photos, deps.metrics),
      promptDue:
        data.profile.visibilityMode === 'public' &&
        !data.profile.privacyChosenAt &&
        !(
          data.profile.privacyPromptSnoozedUntil &&
          data.profile.privacyPromptSnoozedUntil.getTime() > clock.now().getTime()
        ) &&
        (await privacyOn(userId)),
    });
  }

  /**
   * Locks the caller's profile, applies `edit`, and saves through `applyChange`.
   * @param {string} userId
   * @param {(profile: import('../ports.js').ProfileRecord, scope: import('../../../platform/uow.js').UnitOfWorkScope<import('../ports.js').ProfilesStores>) => Promise<{ profile: import('../ports.js').ProfileRecord, changed: import('./changes.js').ChangedField[] } | null>} edit
   *   Returns null when nothing changed.
   */
  async function change(userId, edit) {
    await ensureProfile(userId);
    const changed = await uow.run(async (scope) => {
      const profile = await scope.stores.profiles.findForUpdate(userId);
      if (!profile) throw new ServiceError('NOT_FOUND');
      const result = await edit(profile, scope);
      if (!result) return false;
      await applyChange(scope, result.profile, result.changed, clock.now());
      return true;
    });
    if (changed) await cards.invalidate(userId);
  }

  const getMyProfile = useCase(
    'profiles.getMyProfile',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      return ownView(userId);
    },
  );

  /**
   * Opens a safety review for each scan rule a text matched. The text is already saved in this
   * transaction (never blocked, never changed).
   * @param {{ emit: (event: any, payload: unknown) => Promise<number> }} scope
   * @param {string} userId
   * @param {'bio' | 'prompt'} field
   * @param {string} text
   * @param {{ id: string, version: number, severity: 'review' | 'priority' }[]} review
   */
  async function flagText(scope, userId, field, text, review) {
    for (const rule of review) {
      await scope.emit(profileTextFlagged, {
        userId,
        field,
        ruleId: rule.id,
        ruleVersion: rule.version,
        severity: rule.severity,
        text: text.slice(0, 500),
        flaggedAt: clock.now().toISOString(),
      });
    }
  }

  /** Fields that arrive as `null` to clear them, with the profile property each sets. */
  const OPTIONAL_FIELDS = /** @type {const} */ ({
    drinking: 'drinking',
    smoking: 'smoking',
    workout: 'workout',
    diet: 'diet',
    homeState: 'homeState',
    heightCm: 'heightCm',
    course: 'course',
  });

  const updateMyProfile = useCase(
    'profiles.updateMyProfile',
    /** @param {Record<string, any>} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      // Text rules first, before any lock: a refusal costs nothing.
      const review = typeof input.bio === 'string' ? screenProfileText(input.bio, 'bio') : [];
      await change(userId, async (profile, scope) => {
        const range = mergeAgeRange(profile, input);
        if (!range) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'minAge must not exceed maxAge.',
          });
        }
        /** @type {import('./changes.js').ChangedField[]} */
        const changed = [];
        if (input.name !== undefined) changed.push('name');
        if (input.gender !== undefined) changed.push('gender');
        if (input.interestedIn !== undefined) changed.push('interestedIn');
        if (input.bio !== undefined) changed.push('bio');
        if (input.minAge !== undefined || input.maxAge !== undefined) changed.push('ageRange');
        if (input.onlyMyCollege !== undefined) changed.push('onlyMyCollege');

        const next = {
          ...profile,
          name: input.name ?? profile.name,
          gender: input.gender ?? profile.gender,
          interestedIn: input.interestedIn ?? profile.interestedIn,
          bio: input.bio === undefined ? profile.bio : input.bio,
          ...range,
        };
        // Deprecated (Phase 24, ADR 0115): old clients send `onlyMyCollege`; it sets BOTH the
        // college filter and the college visibility, and `true` brings a visitor back home.
        if (input.onlyMyCollege !== undefined) {
          /** @type {'my_college' | 'all_colleges'} */
          const value = input.onlyMyCollege ? 'my_college' : 'all_colleges';
          const cluster = value === 'my_college' ? null : (profile.discoveryClusterId ?? null);
          /** @type {('discoveryCluster' | 'collegeFilter' | 'collegeVisibility')[]} */
          const settingsChanged = [];
          if (cluster !== (profile.discoveryClusterId ?? null))
            settingsChanged.push('discoveryCluster');
          if (value !== (profile.collegeFilter ?? 'all_colleges'))
            settingsChanged.push('collegeFilter');
          if (value !== (profile.collegeVisibility ?? 'all_colleges')) {
            settingsChanged.push('collegeVisibility');
          }
          if (settingsChanged.length > 0) {
            const at = clock.now();
            const version = await scope.stores.profiles.setDiscoverySettings(
              userId,
              { discoveryClusterId: cluster, collegeFilter: value, collegeVisibility: value },
              at,
            );
            await scope.emit(discoverySettingsChanged, {
              userId,
              version,
              changed: settingsChanged,
              changedAt: at.toISOString(),
            });
            Object.assign(next, {
              discoveryClusterId: cluster,
              collegeFilter: value,
              collegeVisibility: value,
              discoverySettingsVersion: version,
            });
            changed.push(...settingsChanged);
          }
          next.onlyMyCollege = input.onlyMyCollege;
        }
        // --- Profile v2 (ADR 0049) ---
        if (input.lookingFor !== undefined) {
          next.lookingFor = input.lookingFor;
          changed.push('lookingFor');
        }
        if (input.interests !== undefined) {
          next.interests = input.interests;
          changed.push('interests');
        }
        if (input.languages !== undefined) {
          next.languages = input.languages;
          changed.push('languages');
        }
        for (const [key, property] of Object.entries(OPTIONAL_FIELDS)) {
          const value = new Map(Object.entries(input)).get(key);
          if (value === undefined) continue;
          Object.assign(next, { [property]: value });
          const kind = ['drinking', 'smoking', 'workout', 'diet'].includes(key) ? 'lifestyle' : key;
          if (!changed.includes(/** @type {any} */ (kind))) changed.push(/** @type {any} */ (kind));
        }
        if (input.relationshipStyle !== undefined) {
          next.relationshipStyle = input.relationshipStyle;
          // Removing the answer removes its visibility with it.
          if (input.relationshipStyle === null) next.relationshipStyleVisibility = null;
        }
        if (input.relationshipStyleVisibility !== undefined && input.relationshipStyle !== null) {
          next.relationshipStyleVisibility = input.relationshipStyleVisibility;
        }
        if (
          input.relationshipStyle !== undefined ||
          input.relationshipStyleVisibility !== undefined
        ) {
          if (Boolean(next.relationshipStyle) !== Boolean(next.relationshipStyleVisibility)) {
            throw new ServiceError('VALIDATION_FAILED', {
              message: next.relationshipStyle
                ? 'Choose who can see your relationship style.'
                : 'Answer the relationship style question before choosing who can see it.',
            });
          }
          changed.push('relationshipStyle');
        }
        if (input.dealbreakers !== undefined) {
          next.dealbreakers = input.dealbreakers;
          changed.push('dealbreakers');
        }
        // A dealbreaker needs a real answer (ADR 0052); this also catches an answer that was
        // just removed or set to "prefer not to say" while it was still a dealbreaker.
        const bad = invalidDealbreakers({
          dealbreakers: next.dealbreakers ?? [],
          lookingFor: next.lookingFor,
          relationshipStyle: next.relationshipStyle,
          relationshipStyleVisibility: next.relationshipStyleVisibility,
          smoking: next.smoking,
          diet: next.diet,
        });
        if (bad.length > 0) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'A dealbreaker needs an answer other than "prefer not to say".',
            details: { dealbreakers: bad },
          });
        }
        if (typeof input.bio === 'string') await flagText(scope, userId, 'bio', input.bio, review);
        return { profile: next, changed };
      });
      return ownView(userId);
    },
  );

  const putSection = useCase(
    'profiles.putSection',
    /** @param {{ type: string, schemaVersion: number, position: number, data: unknown }} input */
    async (input, ctx) => {
      const definition = registry.get(input.type);
      if (!definition) throw new ServiceError('UNKNOWN_SECTION_TYPE');
      if (input.schemaVersion !== definition.schemaVersion) {
        throw new ServiceError('VALIDATION_FAILED', {
          message: `Section ${input.type} expects schemaVersion ${definition.schemaVersion}.`,
        });
      }
      const parsed = definition.data.safeParse(input.data);
      if (!parsed.success) {
        throw new ServiceError('VALIDATION_FAILED', {
          details: {
            issues: parsed.error.issues.map((i) => ({
              path: i.path.join('.'),
              message: i.message,
            })),
          },
        });
      }
      const userId = /** @type {string} */ (ctx.actor?.userId);
      const entry = {
        userId,
        type: input.type,
        schemaVersion: input.schemaVersion,
        data: parsed.data,
        position: input.position,
      };
      // Prompt answers follow the same text rules as the bio (ADR 0050).
      /** @type {{ text: string, review: { id: string, version: number, severity: 'review' | 'priority' }[] }[]} */
      const screened = [];
      if (input.type === PROMPTS_SECTION.type) {
        for (const item of /** @type {{ items: { answer: string }[] }} */ (parsed.data).items) {
          screened.push({ text: item.answer, review: screenProfileText(item.answer, 'prompt') });
        }
      }
      await change(userId, async (profile, scope) => {
        await scope.stores.sections.upsert({ ...entry, at: clock.now() });
        for (const { text, review } of screened) {
          await flagText(scope, userId, 'prompt', text, review);
        }
        return { profile, changed: ['sections'] };
      });
      return {
        type: entry.type,
        schemaVersion: entry.schemaVersion,
        position: entry.position,
        data: entry.data,
      };
    },
  );

  const deleteSection = useCase(
    'profiles.deleteSection',
    /** @param {{ type: string }} input */
    async (input, ctx) => {
      if (!registry.get(input.type)) throw new ServiceError('UNKNOWN_SECTION_TYPE');
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await change(userId, async (profile, { stores }) => {
        const removed = await stores.sections.remove(userId, input.type);
        return removed === 0 ? null : { profile, changed: ['sections'] };
      });
      return ownView(userId);
    },
  );

  // --- onboarding (Phase 16, ADR 0053) -----------------------------------------------------

  const saveOnboardingStep = useCase(
    'profiles.saveOnboardingStep',
    /** @param {{ step: number }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      const simple = await simpleOnboarding(userId);
      const saved = await uow.run(async (scope) => {
        const { stores } = scope;
        const locked = await stores.profiles.findForUpdate(userId);
        if (!locked) throw new ServiceError('NOT_FOUND');
        const adopted = simple
          ? await adoptSimpleRules(scope, locked, clock.now())
          : { profile: locked, changed: false };
        const profile = adopted.profile;
        const { missing } = await onboardingMissing(stores, profile, simple);
        // Never past the first screen whose requirement is still missing; optional screens
        // (lifestyle, relationship style, dealbreakers) can be skipped freely.
        const stepOf = simple ? SIMPLE_STEP_OF_REQUIREMENT : STEP_OF_REQUIREMENT;
        const firstBlocking = Math.min(
          ONBOARDING_DONE,
          ...missing.map((m) => new Map(Object.entries(stepOf)).get(m) ?? ONBOARDING_DONE),
        );
        if (input.step > firstBlocking) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'Finish the required steps first.',
            details: { allowedStep: firstBlocking },
          });
        }
        const done = profile.onboardingCompletedAt ?? null;
        // A finished onboarding keeps its step; going back to edit never "un-finishes" it.
        const step = done ? ONBOARDING_DONE : input.step;
        if (step !== (profile.onboardingStep ?? 0)) {
          await stores.profiles.setOnboarding(userId, step, done, clock.now());
        }
        return {
          state: { step, completedAt: done ? done.toISOString() : null },
          changed: adopted.changed,
        };
      });
      if (saved.changed) await cards.invalidate(userId);
      return saved.state;
    },
  );

  const completeOnboarding = useCase(
    'profiles.completeOnboarding',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      const simple = await simpleOnboarding(userId);
      const result = await uow.run(async (scope) => {
        const locked = await scope.stores.profiles.findForUpdate(userId);
        if (!locked) throw new ServiceError('NOT_FOUND');
        const profile = simple
          ? (await adoptSimpleRules(scope, locked, clock.now())).profile
          : locked;
        const { missing, mainPhotoFaces } = await onboardingMissing(scope.stores, profile, simple);
        if (missing.length > 0) {
          throw new ServiceError('ONBOARDING_INCOMPLETE', {
            details: mainPhotoFaces ? { missing, mainPhotoFaces } : { missing },
          });
        }
        if (profile.onboardingCompletedAt) {
          return {
            // Adopting the simple rules may have made a finished profile live.
            changed: profile.status !== locked.status,
            completedAt: profile.onboardingCompletedAt,
            status: profile.status,
          };
        }
        const at = clock.now();
        const next = await applyChange(
          scope,
          { ...profile, onboardingStep: ONBOARDING_DONE, onboardingCompletedAt: at },
          ['onboarding'],
          at,
        );
        await scope.emit(profileOnboarded, { userId, completedAt: at.toISOString() });
        return { changed: true, completedAt: at, status: next.status };
      });
      if (result.changed) await cards.invalidate(userId);
      return { completedAt: result.completedAt.toISOString(), status: result.status };
    },
  );

  // Phase 24 (ADR 0118): the one-time "you're live" screen was seen; never shown again.
  const markActivationSeen = useCase(
    'profiles.markActivationSeen',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      await uow.run(({ stores }) => stores.profiles.markActivationSeen(userId, clock.now()));
      return /** @type {const} */ ({ seen: true });
    },
  );

  const deleteMyPhoto = useCase(
    'profiles.deleteMyPhoto',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      let owned = false;
      /** @type {string[]} */
      let hiddenKeys = [];
      await change(userId, async (profile, { stores }) => {
        const photo = await stores.photos.findForUpdate(input.id);
        if (!photo || photo.userId !== userId) return null;
        owned = true;
        // A photo moved to private storage is not among the upload's own objects (ADR 0082).
        if (photo.location === 'private') {
          hiddenKeys = [photo.key1080, photo.key400].filter((k) => typeof k === 'string');
        }
        if (photo.status === 'deleted') return null;
        await stores.photos.setStatus(photo.id, 'deleted', null, clock.now());
        return { profile, changed: ['photos'] };
      });
      // After commit: delete the files (including a result still being processed). Retrying
      // the request repeats this, so a failure here is never permanent.
      if (hiddenKeys.length > 0) await media.deleteObjects(hiddenKeys);
      if (owned) await media.releaseUpload(input.id, userId);
      if (owned) deps.enqueueReconcile?.(userId);
      return ownView(userId);
    },
  );

  const reorderMyPhotos = useCase(
    'profiles.reorderMyPhotos',
    /** @param {{ photoIds: string[] }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await change(userId, async (profile, { stores }) => {
        const current = (await stores.photos.listForUserForUpdate(userId)).filter(
          (p) => p.status !== 'deleted',
        );
        const ids = new Set(input.photoIds);
        const exact =
          ids.size === input.photoIds.length &&
          ids.size === current.length &&
          current.every((p) => ids.has(p.id));
        if (!exact) {
          throw new ServiceError('VALIDATION_FAILED', {
            message: 'List each of your current photos exactly once.',
          });
        }
        const positionOf = new Map(current.map((p) => [p.id, p.position]));
        const moves = input.photoIds.flatMap((id, position) =>
          positionOf.get(id) === position ? [] : [{ id, position }],
        );
        if (moves.length === 0) return null;
        for (const move of moves) {
          await stores.photos.setPosition(move.id, move.position, clock.now());
        }
        return { profile, changed: ['photos'] };
      });
      deps.enqueueReconcile?.(userId);
      return ownView(userId);
    },
  );

  return {
    reorderMyPhotos,
    createEmptyProfile,
    ensureProfile,
    getMyProfile,
    updateMyProfile,
    putSection,
    deleteSection,
    saveOnboardingStep,
    completeOnboarding,
    markActivationSeen,
    deleteMyPhoto,
  };
}
