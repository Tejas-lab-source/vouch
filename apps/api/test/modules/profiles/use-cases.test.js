// @ts-check
import { describe, expect, it } from 'vitest';
import { promptsSection } from '../../../src/modules/profiles/application/prompts.js';
import { buildProfilesHandlers } from '../../../src/modules/profiles/adapters/wiring.js';

const USER = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f';
const PHOTO = '01936f3e-8a4b-7c2d-9e1f-00000000aaaa';
const CTX = {
  actor: {
    userId: USER,
    audience: /** @type {const} */ ('vouch:user'),
    mfa: false,
    sessionId: 's1',
  },
};

/** In-memory profiles dependencies. */
/** @param {{ simple?: boolean }} [options] */
function setup(options = {}) {
  const state = {
    profile: /** @type {any} */ ({
      userId: USER,
      collegeId: 'c1',
      clusterId: 'k1',
      name: 'Aditi',
      gender: 0,
      interestedIn: [1],
      bio: null,
      birthDate: '2005-01-31',
      minAge: 18,
      maxAge: 30,
      status: 'pending',
    }),
    photos: /** @type {Map<string, any>} */ (new Map()),
    sections: /** @type {any[]} */ ([]),
    events: /** @type {any[]} */ ([]),
    media: /** @type {any[]} */ ([]),
    invalidated: /** @type {string[]} */ ([]),
    simpleOn: Boolean(options.simple),
  };
  /** @type {import('../../../src/modules/profiles/ports.js').ProfilesStores} */
  const stores = {
    profiles: {
      insertIfMissing: async () => false,
      find: async () => (state.profile ? { ...state.profile } : null),
      findForUpdate: async () => (state.profile ? { ...state.profile } : null),
      update: async (_id, fields) => void Object.assign(state.profile, fields),
      setHiddenReasons: async (_id, hiddenReasons) =>
        void Object.assign(state.profile, { hiddenReasons }),
      setSimpleRules: async (_id, at) => {
        state.profile.simpleRulesAt ??= at;
      },
      listSimpleCandidates: async (after) =>
        state.profile &&
        state.profile.status === 'pending' &&
        !state.profile.simpleRulesAt &&
        (state.profile.onboardingCompletedAt ||
          (state.profile.hiddenReasons ?? []).includes('profile_upgrade')) &&
        (after === null || USER > after)
          ? [USER]
          : [],
      setOnboarding: async (_id, step, completedAt) =>
        void Object.assign(state.profile, {
          onboardingStep: step,
          onboardingCompletedAt: completedAt,
        }),
      setPrivacy: async () => {},
      setDiscoverySettings: async () => 1,
      markActivated: async () => {
        if (state.profile.activatedAt) return false;
        // As the real store: activation also completes the onboarding (ADR 0118).
        state.profile.activatedAt = new Date();
        state.profile.onboardingStep = 12;
        return true;
      },
      markActivationSeen: async () => {},
      funnelCounts: async () => ({
        pending: 0,
        active: 0,
        hidden: 0,
        activated: 0,
        activationSeen: 0,
      }),
      syncCollegeCluster: async () => [],
      setCollege: async () => null,
      setStudentSettings: async () => 0,
      findActiveMany: async () => [],
      remove: async () => {
        state.profile = null;
        state.photos.clear();
        return 1;
      },
    },
    clusters: {
      list: async () => [],
      byId: async () => null,
      activeCounts: async () => new Map(),
      collegeMoves: async () => [],
    },
    access: { viewsFor: async () => new Map() },
    photos: {
      modeCounts: async () => ({}),
      listForUser: async () => [...state.photos.values()].sort((a, b) => a.position - b.position),
      findForUpdate: async (id) => state.photos.get(id) ?? null,
      listForUserForUpdate: async (userId) =>
        [...state.photos.values()]
          .filter((p) => p.userId === userId)
          .sort((a, b) => a.position - b.position),
      setPosition: async (id, position) => void Object.assign(state.photos.get(id), { position }),
      insert: async (p) => void state.photos.set(p.id, { ...p, userId: p.userId }),
      setFaceCount: async (id, count) =>
        void Object.assign(state.photos.get(id), { faceCount: count }),
      setStatus: async (id, status, keys) =>
        void Object.assign(state.photos.get(id), {
          status,
          key1080: keys?.w1080 ?? null,
          key400: keys?.w400 ?? null,
        }),
      approvedForUsers: async () => [],
      setFaceMatch: async () => {},
      setTargetLocation: async () => 0,
      setLocation: async () => {},
      pendingMoves: async () => [],
      publicHiddenCount: async () => 0,
      setDisabled: async () => 0,
    },
    sections: {
      listForUser: async () => state.sections,
      listForUsers: async () => [],
      upsert: async (s) => {
        state.sections = state.sections.filter((x) => x.type !== s.type);
        state.sections.push(s);
      },
      remove: async (_id, type) => {
        const before = state.sections.length;
        state.sections = state.sections.filter((x) => x.type !== type);
        return before - state.sections.length;
      },
    },
    colleges: { byIds: async () => [{ id: 'c1', name: 'Northfield', clusterId: 'k1' }] },
  };
  const scope = {
    tx: null,
    stores,
    emit: async (/** @type {any} */ e, /** @type {unknown} */ p) =>
      state.events.push({ name: e.name, payload: e.payload.parse(p) }),
    afterCommit: (/** @type {() => unknown} */ fn) => void fn(),
  };
  /** @type {import('../../../src/modules/profiles/ports.js').ProfilesDeps} */
  const deps = {
    useCase: /** @type {any} */ ((/** @type {string} */ _n, /** @type {any} */ h) => h),
    uow: { run: (fn) => fn(/** @type {any} */ (scope)) },
    read: (fn) => fn(stores),
    cards: {
      getMany: async () => ({ found: new Map(), versions: new Map() }),
      setMany: async () => {},
      invalidate: async (id) => void state.invalidated.push(id),
    },
    identity: {
      getUser: async () => ({
        id: USER,
        publicId: 'pub',
        collegeId: 'c1',
        status: 'active',
        birthDate: '2005-01-31',
      }),
      getUsersByIds: async () => [],
    },
    media: {
      deleteObjects: async (keys) => void state.media.push({ deleteObjects: keys }),
      releaseUpload: async (id) => {
        state.media.push({ releaseUpload: id });
        return { released: true };
      },
      photoUrl: (key) => `https://cdn.test/${key}`,
    },
    sections: new Map([['prompts', promptsSection()]]),
    pipelines: { run: async (_name, input) => input },
    clock: { now: () => new Date('2026-11-22T10:00:00Z') },
    photosMax: 6,
    ...(options.simple
      ? {
          flags: {
            isEnabledOr: async (/** @type {string} */ key) =>
              key === 'onboarding.simple.v1' && state.simpleOn,
            isSwitchedOn: async (/** @type {string} */ key) =>
              key === 'onboarding.simple.v1' && state.simpleOn,
          },
        }
      : {}),
  };
  const h = buildProfilesHandlers(deps);
  return { h, state, scope };
}

describe('profile use cases', () => {
  it('refuses an age range whose min exceeds the stored max', async () => {
    const { h } = setup();
    await expect(h.useCases.updateMyProfile({ minAge: 31 }, CTX)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('validates a registered section against its schema and version, and emits sections', async () => {
    const { h, state } = setup();
    const data = { items: [{ promptId: 1, answer: 'Chai, a long walk and a bad movie.' }] };
    const ok = await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data },
      CTX,
    );
    expect(ok).toEqual({ type: 'prompts', schemaVersion: 1, position: 0, data });
    expect(state.events.at(-1)?.payload.changed).toEqual(['sections']);
    await expect(
      h.useCases.putSection(
        {
          type: 'prompts',
          schemaVersion: 1,
          position: 0,
          data: { items: [{ promptId: 1, answer: 'short' }] },
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      h.useCases.putSection({ type: 'prompts', schemaVersion: 2, position: 0, data: {} }, CTX),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      h.useCases.putSection({ type: 'clubs', schemaVersion: 1, position: 0, data: {} }, CTX),
    ).rejects.toMatchObject({ code: 'UNKNOWN_SECTION_TYPE' });
  });

  it('two approved photos activate the profile; deleting one moves it back to pending', async () => {
    const { h, state, scope } = setup();
    // The rest of Profile v2 is complete already; only the photos are missing.
    Object.assign(state.profile, {
      lookingFor: 'long_term',
      bio: 'I like long walks, strong chai and arguing about cricket with strangers.',
      interests: [101, 202, 303],
    });
    state.sections.push({
      userId: USER,
      type: 'prompts',
      schemaVersion: 1,
      position: 0,
      data: { items: [{ promptId: 1, answer: 'Chai, a long walk and a bad movie.' }] },
    });
    for (const id of [PHOTO, `${PHOTO.slice(0, -4)}bbbb`]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
      await h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `photos/k/${id}_1080.webp`, w400: `photos/k/${id}_400.webp` },
        },
        'approved',
        scope,
      );
    }
    expect(state.profile.status).toBe('active');
    const view = await h.useCases.deleteMyPhoto({ id: PHOTO }, CTX);
    expect(view.status).toBe('pending');
    expect(view.photos).toHaveLength(1);
    expect(state.media).toContainEqual({ releaseUpload: PHOTO });
    expect(state.events.at(-1)?.payload).toMatchObject({
      status: 'pending',
      changed: ['photos', 'status'],
    });
    expect(state.invalidated).toContain(USER);
  });

  it('a bio under 30 characters is saved but an active profile goes back to pending', async () => {
    const { h, state, scope } = setup();
    Object.assign(state.profile, {
      lookingFor: 'long_term',
      bio: 'I like long walks, strong chai and arguing about cricket with strangers.',
      interests: [101, 202, 303],
    });
    state.sections.push({
      userId: USER,
      type: 'prompts',
      schemaVersion: 1,
      position: 0,
      data: { items: [{ promptId: 1, answer: 'Chai, a long walk and a bad movie.' }] },
    });
    for (const id of [PHOTO, `${PHOTO.slice(0, -4)}bbbb`]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
      await h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `p/${id}_1080.webp`, w400: `p/${id}_400.webp` },
        },
        'approved',
        scope,
      );
    }
    expect(state.profile.status).toBe('active');
    // The request has no minimum (additive contract, so old clients keep working).
    const view = await h.useCases.updateMyProfile({ bio: 'Hello' }, CTX);
    expect(view.bio).toBe('Hello');
    expect(view.status).toBe('pending');
    expect(view.missingRequirements).toContain('bio');
  });

  it('a late approval of a deleted photo does not bring it back and releases its files', async () => {
    const { h, state, scope } = setup();
    await h.consumers.onPhotoUploaded({ uploadId: PHOTO, userId: USER }, scope);
    await h.useCases.deleteMyPhoto({ id: PHOTO }, CTX);
    await h.consumers.onPhotoResult(
      {
        photoId: PHOTO,
        uploadId: PHOTO,
        userId: USER,
        keys: { w1080: 'photos/k/a', w400: 'photos/k/b' },
      },
      'approved',
      scope,
    );
    expect(state.photos.get(PHOTO)?.status).toBe('deleted');
    expect(state.media.filter((m) => m.releaseUpload === PHOTO)).toHaveLength(2);
  });

  it('reorders exactly the caller’s current photos; anything else is refused', async () => {
    const { h, state, scope } = setup();
    const second = `${PHOTO.slice(0, -4)}bbbb`;
    const third = `${PHOTO.slice(0, -4)}cccc`;
    for (const id of [PHOTO, second, third]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
    }
    await h.useCases.deleteMyPhoto({ id: third }, CTX);
    const view = await h.useCases.reorderMyPhotos({ photoIds: [second, PHOTO] }, CTX);
    expect(view.photos.map((/** @type {any} */ p) => [p.id, p.position])).toEqual([
      [second, 0],
      [PHOTO, 1],
    ]);
    expect(state.invalidated).toContain(USER);
    const events = state.events.length;
    // The same order again is a no-op: no event.
    await h.useCases.reorderMyPhotos({ photoIds: [second, PHOTO] }, CTX);
    expect(state.events).toHaveLength(events);
    for (const photoIds of [[second], [second, PHOTO, third], [second, second], [PHOTO, 'x']]) {
      await expect(h.useCases.reorderMyPhotos({ photoIds }, CTX)).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
    state.photos.get(PHOTO).userId = 'someone-else';
    await expect(
      h.useCases.reorderMyPhotos({ photoIds: [second, PHOTO] }, CTX),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('deleting someone else’s photo id changes nothing (idempotent 200)', async () => {
    const { h, state, scope } = setup();
    await h.consumers.onPhotoUploaded({ uploadId: PHOTO, userId: USER }, scope);
    state.photos.get(PHOTO).userId = 'someone-else';
    await h.useCases.deleteMyPhoto({ id: PHOTO }, CTX);
    expect(state.photos.get(PHOTO)?.status).toBe('pending');
    expect(state.media).toEqual([]);
  });

  it('user.deleted.v1 deletes the photo files, then the profile', async () => {
    const { h, state, scope } = setup();
    await h.consumers.onPhotoUploaded({ uploadId: PHOTO, userId: USER }, scope);
    await h.consumers.onPhotoResult(
      {
        photoId: PHOTO,
        uploadId: PHOTO,
        userId: USER,
        keys: { w1080: 'photos/k/a', w400: 'photos/k/b' },
      },
      'approved',
      scope,
    );
    await h.consumers.onUserDeleted({ userId: USER }, scope);
    expect(state.media).toContainEqual({ deleteObjects: ['photos/k/a', 'photos/k/b'] });
    expect(state.profile).toBeNull();
  });
});

/** Phase 16: Profile v2 (ADRs 0049–0053). */
describe('Profile v2 use cases', () => {
  const BIO = 'I like long walks, strong chai and arguing about cricket with strangers.';
  const PROMPT = { items: [{ promptId: 2, answer: 'Someone who laughs at their own jokes.' }] };

  it('saves the typed fields and reports what changed', async () => {
    const { h, state } = setup();
    const view = await h.useCases.updateMyProfile(
      {
        lookingFor: 'long_term',
        interests: [101, 202, 303],
        drinking: 'sometimes',
        smoking: 'never',
        languages: [1, 2],
        homeState: 'IN-DL',
        heightCm: 170,
        course: 1,
        bio: BIO,
      },
      CTX,
    );
    expect(view).toMatchObject({
      lookingFor: 'long_term',
      interests: [101, 202, 303],
      drinking: 'sometimes',
      languages: [1, 2],
      homeState: 'IN-DL',
      heightCm: 170,
      course: 1,
    });
    expect(state.events.at(-1)?.payload.changed.sort()).toEqual(
      [
        'bio',
        'course',
        'heightCm',
        'homeState',
        'interests',
        'languages',
        'lifestyle',
        'lookingFor',
      ].sort(),
    );
    // Optional fields clear with null.
    const cleared = await h.useCases.updateMyProfile({ heightCm: null, drinking: null }, CTX);
    expect(cleared).toMatchObject({ heightCm: null, drinking: null });
  });

  it('a relationship style needs its visibility; removing the style removes the visibility', async () => {
    const { h } = setup();
    await expect(
      h.useCases.updateMyProfile({ relationshipStyle: 'monogamy' }, CTX),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(
      h.useCases.updateMyProfile({ relationshipStyleVisibility: 'profile' }, CTX),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const ok = await h.useCases.updateMyProfile(
      { relationshipStyle: 'polyamory', relationshipStyleVisibility: 'hidden' },
      CTX,
    );
    expect(ok).toMatchObject({
      relationshipStyle: 'polyamory',
      relationshipStyleVisibility: 'hidden',
    });
    const moved = await h.useCases.updateMyProfile(
      { relationshipStyleVisibility: 'matching_only' },
      CTX,
    );
    expect(moved.relationshipStyleVisibility).toBe('matching_only');
    const gone = await h.useCases.updateMyProfile({ relationshipStyle: null }, CTX);
    expect(gone).toMatchObject({ relationshipStyle: null, relationshipStyleVisibility: null });
  });

  it('dealbreakers need a real answer, and removing the answer is refused while it is one', async () => {
    const { h } = setup();
    await expect(
      h.useCases.updateMyProfile({ dealbreakers: ['smoking'] }, CTX),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await h.useCases.updateMyProfile({ smoking: 'never', diet: 'prefer_not' }, CTX);
    await expect(h.useCases.updateMyProfile({ dealbreakers: ['diet'] }, CTX)).rejects.toMatchObject(
      {
        code: 'VALIDATION_FAILED',
      },
    );
    await h.useCases.updateMyProfile({ dealbreakers: ['smoking'] }, CTX);
    await expect(h.useCases.updateMyProfile({ smoking: null }, CTX)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('refuses links and phone numbers in the bio and in prompt answers, saving nothing', async () => {
    const { h, state } = setup();
    for (const bio of [
      'Find me on https://instagram.com/aditi for more of this kind of thing.',
      'Call me on 98765 43210 whenever you want, I am always around here.',
    ]) {
      await expect(h.useCases.updateMyProfile({ bio }, CTX)).rejects.toMatchObject({
        code: 'PROFILE_TEXT_REJECTED',
      });
    }
    expect(state.profile.bio).toBeNull();
    await expect(
      h.useCases.putSection(
        {
          type: 'prompts',
          schemaVersion: 1,
          position: 0,
          data: { items: [{ promptId: 1, answer: 'Text me on 9876543210 any time please.' }] },
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: 'PROFILE_TEXT_REJECTED' });
    expect(state.sections).toEqual([]);
  });

  it('a scan-rule hit saves the text and opens a safety review; it never blocks', async () => {
    const { h, state } = setup();
    const bio = "I will kill you if you swipe left on me, I'm 15 and proud of it okay.";
    const view = await h.useCases.updateMyProfile({ bio }, CTX);
    expect(view.bio).toBe(bio);
    const flags = state.events.filter((e) => e.name === 'profile.text_flagged.v1');
    expect(flags.map((f) => f.payload.ruleId).sort()).toEqual(['minor_age', 'threat']);
    expect(flags.every((f) => f.payload.field === 'bio' && f.payload.userId === USER)).toBe(true);
    // Prompt answers are screened the same way.
    await h.useCases.putSection(
      {
        type: 'prompts',
        schemaVersion: 1,
        position: 0,
        data: { items: [{ promptId: 1, answer: 'I will kill you if you pass on me.' }] },
      },
      CTX,
    );
    expect(state.events.filter((e) => e.payload.field === 'prompt')).toHaveLength(1);
  });

  it('the prompts section: add, replace, delete, and the profile needs one', async () => {
    const { h, state } = setup();
    expect((await h.useCases.getMyProfile({}, CTX)).missingRequirements).toContain('prompts');
    await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data: PROMPT },
      CTX,
    );
    const view = await h.useCases.getMyProfile({}, CTX);
    expect(view.missingRequirements).not.toContain('prompts');
    expect(view.sections).toHaveLength(1);
    // Two answers for the same prompt are refused.
    await expect(
      h.useCases.putSection(
        {
          type: 'prompts',
          schemaVersion: 1,
          position: 0,
          data: { items: [PROMPT.items[0], PROMPT.items[0]] },
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const after = await h.useCases.deleteSection({ type: 'prompts' }, CTX);
    expect(after.sections).toEqual([]);
    expect(state.events.at(-1)?.payload.changed).toEqual(['sections']);
    await expect(h.useCases.deleteSection({ type: 'nope' }, CTX)).rejects.toMatchObject({
      code: 'UNKNOWN_SECTION_TYPE',
    });
  });

  it('onboarding: steps are saved on the server and cannot skip a required screen', async () => {
    const { h } = setup();
    expect(await h.useCases.saveOnboardingStep({ step: 1 }, CTX)).toEqual({
      step: 1,
      completedAt: null,
    });
    // The stored profile has name and gender and interestedIn, but no looking for yet.
    await expect(h.useCases.saveOnboardingStep({ step: 5 }, CTX)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect((await h.useCases.saveOnboardingStep({ step: 4 }, CTX)).step).toBe(4);
    expect((await h.useCases.saveOnboardingStep({ step: 2 }, CTX)).step).toBe(2);
    expect((await h.useCases.getMyProfile({}, CTX)).onboarding).toEqual({
      step: 2,
      completedAt: null,
    });
  });

  it('completing onboarding checks every requirement on the server and emits once', async () => {
    const { h, state, scope } = setup();
    await expect(h.useCases.completeOnboarding({}, CTX)).rejects.toMatchObject({
      code: 'ONBOARDING_INCOMPLETE',
      details: {
        missing: expect.arrayContaining(['photos', 'lookingFor', 'bio', 'interests', 'prompts']),
      },
    });
    await h.useCases.updateMyProfile(
      { lookingFor: 'long_term', interests: [101, 202, 303], bio: BIO },
      CTX,
    );
    await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data: PROMPT },
      CTX,
    );
    for (const id of [PHOTO, `${PHOTO.slice(0, -4)}bbbb`]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
      await h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `k/${id}_1080`, w400: `k/${id}_400` },
        },
        'approved',
        scope,
      );
    }
    const first = await h.useCases.completeOnboarding({}, CTX);
    expect(first.status).toBe('active');
    const again = await h.useCases.completeOnboarding({}, CTX);
    expect(again.completedAt).toBe(first.completedAt);
    expect(state.events.filter((e) => e.name === 'profile.onboarded.v1')).toHaveLength(1);
    expect(state.profile.onboardingStep).toBe(12);
    // A finished onboarding is never "un-finished" by saving an earlier step.
    expect(await h.useCases.saveOnboardingStep({ step: 3 }, CTX)).toEqual({
      step: 12,
      completedAt: first.completedAt,
    });
  });

  it('Phase 33 (onboarding.simple.v1): photos being checked do not block setup; status waits', async () => {
    const { h, state, scope } = setup({ simple: true });
    await h.useCases.updateMyProfile(
      { lookingFor: 'long_term', interests: [101, 202, 303], bio: BIO },
      CTX,
    );
    await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data: PROMPT },
      CTX,
    );
    const second = `${PHOTO.slice(0, -4)}bbbb`;
    for (const id of [PHOTO, second]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
    }
    // Both photos are still being checked: setup finishes, nobody can see the profile yet.
    const done = await h.useCases.completeOnboarding({}, CTX);
    expect(done.status).toBe('pending');
    expect(state.profile.status).toBe('pending');
    const approve = async (/** @type {string} */ id, /** @type {number | undefined} */ faces) =>
      h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `k/${id}_1080`, w400: `k/${id}_400` },
          ...(faces === undefined ? {} : { faces }),
        },
        'approved',
        scope,
      );
    await approve(PHOTO, 1);
    expect(state.profile.status).toBe('pending');
    await approve(second, undefined);
    // Two approved photos: the profile goes live.
    expect(state.profile.status).toBe('active');
    const view = await h.useCases.getMyProfile({}, CTX);
    expect(view.photos.map((/** @type {any} */ p) => p.faces)).toEqual([1, null]);
  });

  it('Phase 33: a main photo with no face is a tip only (the notice says faces are not required)', async () => {
    const { h, scope } = setup({ simple: true });
    await h.useCases.updateMyProfile(
      { lookingFor: 'long_term', interests: [101, 202, 303], bio: BIO },
      CTX,
    );
    await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data: PROMPT },
      CTX,
    );
    const second = `${PHOTO.slice(0, -4)}bbbb`;
    for (const [id, faces] of /** @type {const} */ ([
      [PHOTO, 0],
      [second, 1],
    ])) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
      await h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `k/${id}_1080`, w400: `k/${id}_400` },
          faces,
        },
        'approved',
        scope,
      );
    }
    const done = await h.useCases.completeOnboarding({}, CTX);
    expect(done.status).toBe('active');
    const view = await h.useCases.getMyProfile({}, CTX);
    expect(view.photos[0]?.faces).toBe(0);
  });

  /** Uploads and approves two photos. @param {any} h @param {any} scope */
  const twoApprovedPhotos = async (h, scope) => {
    for (const id of [PHOTO, `${PHOTO.slice(0, -4)}bbbb`]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
      await h.consumers.onPhotoResult(
        {
          photoId: id,
          uploadId: id,
          userId: USER,
          keys: { w1080: `k/${id}_1080`, w400: `k/${id}_400` },
        },
        'approved',
        scope,
      );
    }
  };

  it('Phase 33 Stage 3: the simple rules need no bio or prompts, and survive the flag going off', async () => {
    const { h, state, scope } = setup({ simple: true });
    await h.useCases.saveOnboardingStep({ step: 2 }, CTX);
    expect(state.profile.simpleRulesAt).toBeInstanceOf(Date);
    await h.useCases.updateMyProfile({ lookingFor: 'long_term', interests: [101, 202, 303] }, CTX);
    await twoApprovedPhotos(h, scope);
    const done = await h.useCases.completeOnboarding({}, CTX);
    expect(done.status).toBe('active');
    const view = await h.useCases.getMyProfile({}, CTX);
    const bio = view.profileState.completion.items.find((/** @type {any} */ i) => i.key === 'bio');
    expect(bio).toMatchObject({ state: 'missing', required: false });
    expect(view.profileState.completion.items).toHaveLength(9);
    expect(view.profileState.completion.percent).toBe(100);
    // The owner switches the flag off: the profile stays active, also after another edit.
    state.simpleOn = false;
    await h.useCases.updateMyProfile({ interests: [101, 202, 303, 404] }, CTX);
    expect(state.profile.status).toBe('active');
    expect(state.profile.simpleRulesAt).toBeInstanceOf(Date);
  });

  it('Phase 33 Stage 3: with the flag off a bio and a prompt are still required (today)', async () => {
    const { h, scope } = setup();
    await h.useCases.updateMyProfile({ lookingFor: 'long_term', interests: [101, 202, 303] }, CTX);
    await twoApprovedPhotos(h, scope);
    await expect(h.useCases.completeOnboarding({}, CTX)).rejects.toMatchObject({
      code: 'ONBOARDING_INCOMPLETE',
      details: { missing: ['bio', 'prompts'] },
    });
  });

  it('Phase 33 Stage 3: the recheck job is a no-op with the flag off and safe to repeat', async () => {
    const { h, state, scope } = setup({ simple: true });
    await h.useCases.updateMyProfile({ lookingFor: 'long_term', interests: [101, 202, 303] }, CTX);
    await twoApprovedPhotos(h, scope);
    // An older account asked to "update your profile" (no bio, no prompts).
    Object.assign(state.profile, { status: 'pending', hiddenReasons: ['profile_upgrade'] });
    state.simpleOn = false;
    expect(await h.jobs.simpleRecheck()).toMatchObject({ skipped: 'flag_off' });
    expect(state.profile.status).toBe('pending');
    state.simpleOn = true;
    expect(await h.jobs.simpleRecheck()).toEqual({ checked: 1, activated: 1 });
    expect(state.profile.status).toBe('active');
    expect(await h.jobs.simpleRecheck()).toEqual({ checked: 0, activated: 0 });
  });

  it('with the flag off, onboarding still waits for two approved photos (today)', async () => {
    const { h, scope } = setup();
    await h.useCases.updateMyProfile(
      { lookingFor: 'long_term', interests: [101, 202, 303], bio: BIO },
      CTX,
    );
    await h.useCases.putSection(
      { type: 'prompts', schemaVersion: 1, position: 0, data: PROMPT },
      CTX,
    );
    for (const id of [PHOTO, `${PHOTO.slice(0, -4)}bbbb`]) {
      await h.consumers.onPhotoUploaded({ uploadId: id, userId: USER }, scope);
    }
    await expect(h.useCases.completeOnboarding({}, CTX)).rejects.toMatchObject({
      code: 'ONBOARDING_INCOMPLETE',
      details: { missing: ['photos'] },
    });
  });
});
