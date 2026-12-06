// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';
import { radarHelpers } from './helpers.js';

/**
 * Phase 18, ADR 0070 (follow-up): a position sent the wrong way (strings, malformed, out of
 * range) is refused without echoing it, and appears in no log line. Real HTTP stack, real
 * validation, every log line at debug level captured.
 */
describe('radar routes never echo or log a position (Phase 18)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof radarHelpers>} */
  let r;
  /** @type {string[]} */
  const logLines = [];

  beforeAll(async () => {
    b = await startBackend(
      { RADAR_ENABLED: 'true', RADAR_PING_MIN_SECONDS: '0', RADAR_ZONES_MAX: '3' },
      { logStream: { write: (line) => void logLines.push(line) } },
    );
    r = radarHelpers(b);
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const LAT = '12.3456789123';
  const LNG = '77.9876543210';
  const SENTINELS = [LAT, LNG, 'LATSENTINEL', 'LNGSENTINEL', 'NAMESENTINEL'];

  it('strings and malformed values: no value in the response, none in any log line', async () => {
    const user = await r.radarUser();
    expect((await r.start(user)).status).toBe(200);
    const bad = [
      { lat: LAT, lng: LNG, accuracyM: '20' },
      { lat: 'LATSENTINEL', lng: 'LNGSENTINEL', accuracyM: 20 },
      { lat: Number(LAT), lng: LNG, accuracyM: 20 },
      { lat: [Number(LAT)], lng: { v: Number(LNG) }, accuracyM: 20 },
      { lat: null, lng: null, accuracyM: null },
      { lat: 91.3456789123, lng: Number(LNG), accuracyM: 20, extraLATSENTINEL: LAT },
      { lat: Number(LAT), lng: 200.987654321, accuracyM: 20 },
      { lat: Number(LAT), lng: Number(LNG), accuracyM: -20 },
    ];
    /** @type {{ status: number, body: any, text: string }[]} */
    const answers = [];
    for (const body of bad) {
      const res = await b.call('PUT', '/v1/radar/position', { token: user.token, body });
      answers.push({ status: res.status, body: res.body, text: JSON.stringify(res.body) });
    }
    for (const body of bad) {
      const res = await b.call('PUT', `/v1/me/radar/private-zones/${b.app.platform.newId()}`, {
        token: user.token,
        body: { ...body, label: 'NAMESENTINEL' },
      });
      answers.push({ status: res.status, body: res.body, text: JSON.stringify(res.body) });
    }
    for (const answer of answers) {
      expect(answer.status).toBe(400);
      expect(answer.body.error.code).toBe('VALIDATION_FAILED');
      expect(answer.body.error.details).toBeUndefined();
      for (const sentinel of SENTINELS) expect(answer.text).not.toContain(sentinel);
    }
    // Query strings on radar GETs are as quiet.
    const get = await b.call('GET', `/v1/radar/nearby?lat=${LAT}&lng=${LNG}`, {
      token: user.token,
    });
    for (const sentinel of SENTINELS) expect(JSON.stringify(get.body)).not.toContain(sentinel);
    // The whole run, every level.
    const logged = logLines.join('');
    expect(logged.length).toBeGreaterThan(0);
    for (const sentinel of SENTINELS) expect(logged).not.toContain(sentinel);
    expect(logged).not.toContain('/v1/radar/position');
  }, 180_000);
});
