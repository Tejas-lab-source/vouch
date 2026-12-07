// @ts-check
import { expect } from 'vitest';

/** Test settings: Search on, roomy limits (the limit tests lower them). */
export const SEARCH_ENV = {
  SEARCH_ENABLED: 'true',
  SEARCH_PER_MINUTE: '120',
  SEARCH_PER_DAY: '1000',
  SEARCH_LIKES_PER_DAY: '500',
  // The abuse thresholds are out of the way; the abuse tests lower them.
  SEARCH_ANOMALY_SAME_TARGET: '1000',
  SEARCH_ANOMALY_BLOCKER_HITS: '1000',
  SEARCH_ANOMALY_VARIANTS: '1000',
  SEARCH_ANOMALY_LIMIT_HITS: '1000',
  RATE_LIMIT_USER_MINUTE: '6000',
  REPORTER_MIN_ACCOUNT_DAYS: '0',
  REPORT_BURST_LINKED: '50',
};

/**
 * Helpers shared by the Search integration tests.
 * @param {Awaited<ReturnType<typeof import('../phase10/harness.js').startBackend>>} b
 */
export function searchHelpers(b) {
  const sql = b.infra.admin;

  /**
   * A user with a complete profile and a chosen discoverability.
   * @param {{ name?: string, discoverability?: 'nobody' | 'my_college' | 'all_colleges' | null, profile?: Record<string, unknown>, gender?: number, interestedIn?: number[] }} [opts]
   */
  async function searchUser({
    name = 'Asha',
    discoverability = 'my_college',
    profile,
    gender,
    interestedIn,
  } = {}) {
    // With the privacy flag on, a new profile waits for the person's choice; sign up with it off
    // (people are public, as migrated) like the privacy tests do.
    if (/** @type {any} */ (b).flagOn) await /** @type {any} */ (b).flagOn(false);
    const user = await b.signUp();
    await b.completeProfile(user, {
      name,
      ...(gender === undefined ? {} : { gender }),
      ...(interestedIn ? { interestedIn } : {}),
    });
    if (profile) {
      const patched = await b.call('PATCH', '/v1/me/profile', { token: user.token, body: profile });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    }
    if (discoverability) await choose(user, discoverability);
    return user;
  }
  /**
   * Makes a person private through the real privacy API (needs a backend from
   * `startPrivacyBackend`): face check, flag on, then the mode and the preview fields.
   * @param {any} user @param {string[]} [visibleFields]
   */
  async function makePrivate(user, visibleFields = []) {
    const h = /** @type {any} */ (b);
    await h.verifyFace(user);
    await h.flagOn();
    const res = await h.putPrivacy(user.token, { mode: 'private', visibleFields });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await h.eventually(async () => {
      const photos = await h.photosOf(user.id);
      return photos.every((/** @type {any} */ p) => p.location === p.target_location);
    }, 45_000);
    return res;
  }
  /** @param {{ token: string }} user @param {string} discoverability */
  async function choose(user, discoverability) {
    const res = await b.call('PUT', '/v1/me/search-settings', {
      token: user.token,
      body: { discoverability },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res;
  }
  /** @param {{ token: string }} user @param {Record<string, string | number | undefined>} query */
  function search(user, query) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined) params.set(k, String(v));
    return b.call('GET', `/v1/search/people?${params}`, { token: user.token });
  }
  /** The public ids a search returns. @param {{ token: string }} user @param {Record<string, string | number | undefined>} query */
  async function found(user, query) {
    const res = await search(user, query);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return /** @type {string[]} */ (res.body.results.map((/** @type {any} */ r) => r.card.userId));
  }
  /** @param {{ token: string }} user @param {string} targetPublicId */
  const like = (user, targetPublicId) =>
    b.call('POST', `/v1/search/like/${targetPublicId}`, { token: user.token, body: {} });
  return { sql, searchUser, makePrivate, choose, search, found, like };
}
