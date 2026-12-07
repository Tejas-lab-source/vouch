// @ts-check
/* eslint-disable security/detect-object-injection -- fixed test tables, not user input */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPrivacyBackend } from '../privacy/helpers.js';
import { SEARCH_ENV, searchHelpers } from './helpers.js';

const SETUP_MS = 600_000;

/**
 * Visible-fields-only matching (Phase 21, ADR 0089). A filter matches a person only on a field
 * the searcher may see: a public profile shows everything; a private one shows only the fields
 * its owner chose for the preview card. Tested for every filterable field, both ways: the hidden
 * value does not match (the person is not found, and does not rank higher), the visible one does.
 *
 * Private people need a face-checked cover photo, which is slow, so every person is made once.
 */
describe('people search: visible fields only (Phase 21)', () => {
  /** @type {Awaited<ReturnType<typeof startPrivacyBackend>>} */
  let b;
  /** @type {ReturnType<typeof searchHelpers>} */
  let s;
  /** @type {any} */
  let me;
  /** @type {string} */
  let collegeId;
  const sql = () => b.infra.admin;

  /** The same facts for everyone in a field group, so only the privacy differs. */
  const FIELDS = /** @type {const} */ ({
    course: { facts: { course: 3 }, query: { course: '3' } },
    homeState: { facts: { homeState: 'IN-MH' }, query: { homeState: 'IN-MH' } },
    interests: { facts: { interests: [109, 201, 301] }, query: { interests: '109' } },
  });
  /** @type {Record<string, Record<string, any>>} */
  const people = {};
  /** @type {Record<string, any>} */
  const extra = {};

  /**
   * @param {{ mode: 'public' | 'private', visible?: string[], course?: number, homeState?: string, interests?: readonly number[], gradYear?: number, name: string }} o
   */
  async function person(o) {
    const user = Object.assign(await s.searchUser({ name: o.name }), { name: o.name });
    await sql()`UPDATE profiles.profiles SET course = ${o.course ?? null},
        home_state = ${o.homeState ?? null}, interests = ${o.interests ?? [101, 201, 301]}
      WHERE user_id = ${user.id}`;
    if (o.gradYear) {
      await sql()`UPDATE identity.users SET grad_year = ${o.gradYear} WHERE id = ${user.id}`;
    }
    if (o.mode === 'private') await s.makePrivate(user, o.visible ?? []);
    return user;
  }
  /** @param {Record<string, string | number>} query */
  const ids = (query) => s.found(me, { collegeId, ...query });

  beforeAll(async () => {
    b = await startPrivacyBackend(SEARCH_ENV);
    s = searchHelpers(b);
    me = await s.searchUser({ name: 'Seeker' });
    [{ college_id: collegeId }] =
      await sql()`SELECT college_id FROM identity.users WHERE id = ${me.id}`;
    const others = { course: 'homeState', homeState: 'course', interests: 'course' };
    for (const [field, { facts }] of Object.entries(FIELDS)) {
      {
        const tag = field.slice(0, 3);
        const group = {
          hidden: await person({ mode: 'private', visible: [], name: `Hid${tag}`, ...facts }),
          shown: await person({ mode: 'private', visible: [field], name: `Shw${tag}`, ...facts }),
          otherShown: await person({
            mode: 'private',
            visible: [/** @type {string} */ (new Map(Object.entries(others)).get(field))],
            name: `Oth${tag}`,
            ...facts,
          }),
          pub: await person({ mode: 'public', name: `Pub${tag}`, ...facts }),
          unset: await person({
            mode: 'private',
            visible: [field],
            name: `Uns${tag}`,
            ...facts,
          }),
        };
        // Never chose: the same as private with nothing shown (the safer reading).
        await sql()`UPDATE profiles.profiles SET visibility_mode = NULL, visible_fields = '{}'
          WHERE user_id = ${group.unset.id}`;
        people[field] = group;
      }
    }
    const allVisible = ['course', 'homeState', 'interests'];
    extra.gradPrivate = await person({
      mode: 'private',
      visible: allVisible,
      gradYear: 2031,
      name: 'Gradpri',
    });
    extra.gradPublic = await person({ mode: 'public', gradYear: 2032, name: 'Gradpub' });
    extra.agePrivate = await person({ mode: 'private', visible: [], name: 'Ageprivate' });
    extra.lastName = await person({ mode: 'private', visible: [], name: 'Devika Joshiwala' });
    extra.lastNamePublic = await person({ mode: 'public', name: 'Farida Kulkarniwala' });
    extra.rankVisible = await person({
      mode: 'private',
      visible: ['course'],
      course: 4,
      name: 'Rheana',
    });
    extra.rankHidden = await person({ mode: 'private', visible: [], course: 4, name: 'Rheana' });
  }, SETUP_MS);
  afterAll(async () => {
    await b?.stop();
  }, SETUP_MS);

  for (const [field, { query }] of Object.entries(FIELDS)) {
    describe(field, () => {
      it('a private profile that hides the field is not matched on it', async () => {
        expect(await ids(query)).not.toContain(people[field]?.hidden.publicId);
      });
      it('a private profile that shows the field is matched', async () => {
        expect(await ids(query)).toContain(people[field]?.shown.publicId);
      });
      it('a private profile that shows other fields (not this one) is not matched on it', async () => {
        expect(await ids(query)).not.toContain(people[field]?.otherShown.publicId);
      });
      it('a public profile is matched', async () => {
        expect(await ids(query)).toContain(people[field]?.pub.publicId);
      });
      it('a profile that never chose (treated as private) is not matched on it', async () => {
        expect(await ids(query)).not.toContain(people[field]?.unset.publicId);
      });
    });
  }

  describe('graduation year (public profiles only)', () => {
    it('private: not matched, even when the year is right', async () => {
      expect(await ids({ gradYear: 2031 })).not.toContain(extra.gradPrivate.publicId);
    });
    it('public: matched, and the year is shown with the result', async () => {
      const res = await s.search(me, { collegeId, gradYear: 2032 });
      const hit = res.body.results.find(
        (/** @type {any} */ r) => r.card.userId === extra.gradPublic.publicId,
      );
      expect(hit?.gradYear).toBe(2032);
    });
    it('a private result never carries a year', async () => {
      const res = await s.search(me, { name: extra.gradPrivate.name });
      const hit = res.body.results.find(
        (/** @type {any} */ r) => r.card.userId === extra.gradPrivate.publicId,
      );
      expect(hit).toBeDefined();
      expect(hit.card.view).toBe('preview');
      expect(hit.gradYear).toBeUndefined();
    });
  });

  describe('age (always on the card)', () => {
    it('matches on the age the card shows, public or private', async () => {
      const t = extra.agePrivate;
      const res = await s.search(me, { name: t.name });
      const card = res.body.results.find(
        (/** @type {any} */ r) => r.card.userId === t.publicId,
      ).card;
      expect(card.view).toBe('preview');
      expect(await ids({ ageMin: card.age, ageMax: card.age, course: 3 })).not.toContain(
        t.publicId,
      );
      // Everyone in the fixture has the same age, so look through both pages.
      const both = async (/** @type {number} */ min, /** @type {number} */ max) => [
        ...(await s.found(me, { collegeId, ageMin: min, ageMax: max })),
        ...(await s.found(me, { collegeId, ageMin: min, ageMax: max, page: 2 })),
      ];
      expect(await both(card.age, card.age)).toContain(t.publicId);
      expect(await both(card.age + 2, card.age + 3)).not.toContain(t.publicId);
    });
  });

  describe('name and college are always visible; last names never', () => {
    it('matches the first name only, on any profile', async () => {
      const t = extra.lastName;
      expect(await s.found(me, { name: 'Devika' })).toContain(t.publicId);
      expect(await s.found(me, { name: 'Joshiwala' })).not.toContain(t.publicId);
      expect(await s.found(me, { name: 'Devika Joshiwala' })).toContain(t.publicId);
    });
    it('the card of a result shows a first name, never a last name', async () => {
      const t = extra.lastNamePublic;
      const res = await s.search(me, { name: 'Farida' });
      const card = res.body.results.find(
        (/** @type {any} */ r) => r.card.userId === t.publicId,
      ).card;
      expect(card.name).toBe('Farida');
      expect(JSON.stringify(card)).not.toContain('Kulkarniwala');
    });
  });

  describe('a hidden field does not help a person rank higher', () => {
    it('with a name, only matches on visible fields add to the score', async () => {
      const res = await s.found(me, { name: 'Rheana', course: 4 });
      const { rankVisible, rankHidden } = extra;
      expect(res.indexOf(rankVisible.publicId)).toBeGreaterThanOrEqual(0);
      expect(res.indexOf(rankHidden.publicId)).toBeGreaterThanOrEqual(0);
      expect(res.indexOf(rankVisible.publicId)).toBeLessThan(res.indexOf(rankHidden.publicId));
    });
  });
});
