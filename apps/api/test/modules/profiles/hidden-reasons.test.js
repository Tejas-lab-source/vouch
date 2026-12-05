// @ts-check
import { describe, expect, it } from 'vitest';
import { makeProfileModeration } from '../../../src/modules/profiles/application/moderation.js';

/** One complete profile with two approved photos, in memory. */
function setup() {
  /** @type {any} */
  const profile = {
    userId: 'u1',
    name: 'Asha',
    gender: 0,
    interestedIn: [1],
    bio: 'A complete bio that is comfortably longer than thirty characters.',
    lookingFor: 'long_term',
    interests: [101, 102, 103],
    languages: [],
    dealbreakers: [],
    birthDate: '2004-01-01',
    minAge: 18,
    maxAge: 30,
    status: 'active',
    hiddenReasons: [],
  };
  const events = /** @type {any[]} */ ([]);
  const stores = /** @type {any} */ ({
    profiles: {
      findForUpdate: async () => ({ ...profile }),
      find: async () => ({ ...profile }),
      update: async (/** @type {string} */ _id, /** @type {any} */ fields) =>
        void Object.assign(profile, {
          ...fields,
          hiddenReasons: fields.status === 'hidden' ? fields.hiddenReasons : [],
        }),
      setHiddenReasons: async (/** @type {string} */ _id, /** @type {any} */ reasons) =>
        void Object.assign(profile, { hiddenReasons: reasons }),
    },
    photos: {
      listForUser: async () => [{ status: 'approved' }, { status: 'approved' }],
    },
    sections: {
      listForUser: async () => [
        { type: 'prompts', data: { items: [{ promptId: 1, answer: 'A long enough answer.' }] } },
      ],
    },
  });
  const moderation = makeProfileModeration(
    /** @type {any} */ ({
      uow: {
        run: (/** @type {any} */ fn) =>
          fn({
            stores,
            emit: async (/** @type {any} */ e, /** @type {any} */ p) => void events.push({ e, p }),
          }),
      },
      read: (/** @type {any} */ fn) => fn(stores),
      cards: { invalidate: async () => {} },
      clock: { now: () => new Date('2026-11-28T00:00:00Z') },
    }),
  );
  return { profile, moderation, events };
}

describe('hidden reasons (Phase 15A)', () => {
  it('a profile stays hidden while any reason remains', async () => {
    const { profile, moderation } = setup();
    await moderation.hide('u1'); // a report
    await moderation.hide('u1', {}, 'graduation');
    expect(profile).toMatchObject({ status: 'hidden', hiddenReasons: ['report', 'graduation'] });
    // Re-verifying the graduation does not undo the moderator's hide...
    await moderation.lift('u1', 'graduation');
    expect(profile).toMatchObject({ status: 'hidden', hiddenReasons: ['report'] });
    // ...and the moderator's unhide does not lift a graduation pause.
    await moderation.hide('u1', {}, 'graduation');
    await moderation.unhide('u1');
    expect(profile).toMatchObject({ status: 'hidden', hiddenReasons: ['graduation'] });
    await moderation.lift('u1', 'graduation');
    expect(profile).toMatchObject({ status: 'active', hiddenReasons: [] });
  });

  it('hiding and lifting are idempotent', async () => {
    const { profile, moderation, events } = setup();
    await moderation.hide('u1', {}, 'graduation');
    await moderation.hide('u1', {}, 'graduation');
    await moderation.lift('u1', 'report');
    expect(profile.hiddenReasons).toEqual(['graduation']);
    const statusChanges = events.filter((x) => x.e.name === 'profile.updated.v1');
    expect(statusChanges).toHaveLength(1);
  });
});
