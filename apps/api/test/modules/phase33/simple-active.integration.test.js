// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 33, Stage 8 (found by the end-to-end journey): a profile on the simple rules can be active
 * without a bio; a profile on the old rules still cannot. The other requirements still hold.
 */
describe('Phase 33: the database rule for an active profile', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {any} */
  let u;

  beforeAll(async () => {
    b = await startBackend();
    u = await b.signUp();
    await b.completeProfile(u);
    await b.activateProfile(u);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => b?.stop(), HOOK_TIMEOUT_MS);

  it('allows an active simple profile with no bio', async () => {
    await b.infra.admin`UPDATE profiles.profiles SET simple_rules_at = now(), bio = NULL
      WHERE user_id = ${u.id}`;
    const [row] = await b.infra
      .admin`SELECT status, bio FROM profiles.profiles WHERE user_id = ${u.id}`;
    expect(row).toEqual({ status: 'active', bio: null });
  });

  it('still refuses an active old-rules profile with no bio, and missing interests on any', async () => {
    await expect(
      b.infra.admin`UPDATE profiles.profiles SET simple_rules_at = NULL WHERE user_id = ${u.id}`,
    ).rejects.toThrow(/profiles_active_complete/);
    await expect(
      b.infra.admin`UPDATE profiles.profiles SET interests = '{}' WHERE user_id = ${u.id}`,
    ).rejects.toThrow(/profiles_active_complete/);
  });
});
