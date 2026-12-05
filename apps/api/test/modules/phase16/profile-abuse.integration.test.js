// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 16, Stage 4: abuse of Profile v2 over HTTP. Catalog ids are checked on the server, text
 * rules cannot be dodged, onboarding cannot be completed with missing fields, and a relationship
 * style that is not shown on the profile never reaches another person (ADR 0052).
 */
describe('Profile v2 abuse (Phase 16, Stage 4)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {any} user @param {object} body */
  const patch = (user, body) => b.call('PATCH', '/v1/me/profile', { token: user.token, body });
  /** @param {any} user @param {unknown[]} items */
  const prompts = (user, items) =>
    b.call('PUT', '/v1/me/profile/sections/prompts', {
      token: user.token,
      body: { schemaVersion: 1, position: 0, data: { items } },
    });

  it('invalid catalog ids and values are refused, and nothing is saved', async () => {
    const user = await b.signUp();
    const bad = [
      { interests: [101, 201, 99999] },
      { interests: [101, 101, 201] },
      { interests: [101, 201] },
      { languages: [999] },
      { homeState: 'IN-XX' },
      { course: 9999 },
      { heightCm: 50 },
      { lookingFor: 'marriage_tomorrow' },
      { diet: 'carnivore' },
      { dealbreakers: ['languages'] },
      { dealbreakers: ['smoking', 'smoking'] },
    ];
    for (const body of bad) {
      const res = await patch(user, body);
      expect([400, 422], JSON.stringify(body)).toContain(res.status);
    }
    const mine = await b.call('GET', '/v1/me/profile', { token: user.token });
    expect(mine.body.interests ?? []).toEqual([]);
    expect(mine.body.course ?? null).toBeNull();
    expect((await prompts(user, [{ promptId: 31, answer: 'a long enough answer' }])).status).toBe(
      400,
    );
  });

  it('links and phone numbers in prompt answers and the bio are refused', async () => {
    const user = await b.signUp();
    for (const answer of [
      'find me at https://example.com/me please',
      'call me on 98765 43210 anytime',
      'reach me: +91 98765-43210 ok',
      'my insta is www.example.com/me',
      'mail me a@b.co if you like',
    ]) {
      const res = await prompts(user, [{ promptId: 1, answer }]);
      expect(res.status, answer).toBe(422);
    }
    const bio = await patch(user, { bio: 'Hello! Text me on 9876543210 and we can talk then.' });
    expect(bio.status).toBe(422);
  });

  it('completing onboarding with missing fields is refused with the list of what is missing', async () => {
    const user = await b.signUp();
    const res = await b.call('POST', '/v1/me/onboarding/complete', {
      token: user.token,
      body: {},
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ONBOARDING_INCOMPLETE');
    expect(res.body.error.details.missing.length).toBeGreaterThan(0);
    // Skipping ahead past the first missing step is refused too.
    const skip = await b.call('PUT', '/v1/me/onboarding/step', {
      token: user.token,
      body: { step: 12 },
    });
    expect(skip.status).toBe(400);
    const mine = await b.call('GET', '/v1/me/profile', { token: user.token });
    expect(mine.body.status).not.toBe('active');
  });

  it('a relationship style that is hidden or matching-only is never on another person’s card', async () => {
    const [a, c] = [await b.signUp(), await b.signUp()];
    const matchId = await b.match(a, c);
    const cardOf = async (/** @type {any} */ viewer, /** @type {any} */ other) => {
      const list = await b.call('GET', '/v1/matches', { token: viewer.token });
      const found = list.body.items.find(
        (/** @type {any} */ m) => m.id === matchId || m.matchId === matchId,
      );
      expect(found.user.userId).toBe(other.publicId);
      return JSON.stringify(found);
    };
    for (const visibility of ['hidden', 'matching_only']) {
      const saved = await patch(a, {
        relationshipStyle: 'polyamory',
        relationshipStyleVisibility: visibility,
      });
      expect(saved.status).toBe(200);
      const seen = await cardOf(c, a);
      expect(seen).not.toContain('polyamory');
      expect(seen).not.toContain('relationshipStyle');
    }
    // Shown on the profile: now it is on the card.
    await patch(a, { relationshipStyle: 'polyamory', relationshipStyleVisibility: 'profile' });
    expect(await cardOf(c, a)).toContain('polyamory');
  }, 90_000);
});
