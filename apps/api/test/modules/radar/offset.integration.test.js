// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { at, radarHelpers } from './helpers.js';

/**
 * The keyed offset (Phase 18, Stage 3b, ADR 0071), end to end: every viewer, in every session,
 * sees a person at the same shown position, so looking again or from a second account cannot
 * average the offset out.
 */
describe('radar offset (Phase 18, Stage 3b)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;

  beforeAll(async () => {
    b = await startBackend({
      RADAR_ENABLED: 'true',
      RADAR_PING_MIN_SECONDS: '0',
      RADAR_NEARBY_PER_MINUTE: '600',
      RADAR_MAX_SPEED_MPS: '200',
      RADAR_OFFSET_M: '150',
    });
    r = radarHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('two viewers in one place, and the same viewers after the people restart their sessions, see the same bands', async () => {
    const spot = 30;
    const targets = [];
    for (const cells of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const user = await r.radarUser();
      await r.onRadar(user, at(spot, cells));
      targets.push({ user, cells });
    }
    const viewers = [await r.radarUser(), await r.radarUser()];
    for (const v of viewers) await r.onRadar(v, at(spot, 0));
    const ids = new Set(targets.map((t) => t.user.publicId));
    const bandsOf = async (/** @type {any} */ v) =>
      Object.fromEntries(Object.entries((await r.seen(v)).bands).filter(([id]) => ids.has(id)));
    const first = await bandsOf(viewers[0]);
    expect(Object.keys(first).length).toBeGreaterThan(3);
    // A second account in the same place sees exactly the same.
    expect(await bandsOf(viewers[1])).toEqual(first);
    // The people stop and start again; the viewers look again (a fresh snapshot).
    for (const { user, cells } of targets) {
      await b.call('DELETE', '/v1/radar/session', { token: user.token });
      await r.onRadar(user, at(spot, cells));
    }
    for (const v of viewers) await r.ping(v, at(spot, 0));
    expect(await bandsOf(viewers[0])).toEqual(first);
    expect(await bandsOf(viewers[1])).toEqual(first);
  }, 300_000);
});
