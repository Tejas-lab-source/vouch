// @ts-check
import Fastify, { LogController } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createErrorHandler, notFoundHandler } from '../../src/platform/errors.js';
import { createLogger } from '../../src/platform/logger.js';
import { scrubBreadcrumb, scrubErrorEvent } from '../../src/platform/observability.js';
import { isRadarUrl, pathOf } from '../../src/platform/radar-privacy.js';

/** Values that must never show up anywhere. None of them looks like a coordinate pair. */
const SENTINELS = ['12.3456789123', '77.9876543210', 'LATSENTINEL', 'LNGSENTINEL', 'ZONESENTINEL'];

/** @param {unknown} value */
const text = (value) => JSON.stringify(value);

function build() {
  /** @type {string[]} */
  const lines = [];
  const destination = new Writable({
    write(chunk, _enc, done) {
      lines.push(String(chunk));
      done();
    },
  });
  const logger = createLogger({ level: 'debug', destination });
  /** @type {unknown[]} */
  const reported = [];
  const app = /** @type {import('fastify').FastifyInstance} */ (
    /** @type {unknown} */ (
      Fastify({
        loggerInstance: logger,
        logController: new LogController({
          disableRequestLogging: (/** @type {{ url?: string }} */ req) => isRadarUrl(req.url),
        }),
      })
    )
  );
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(createErrorHandler((e) => void reported.push(e)));
  app.setNotFoundHandler(notFoundHandler);
  const body = z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  });
  app.put('/v1/radar/position', { schema: { body } }, async () => ({ ok: true }));
  app.post('/v1/me/radar/private-zones', { schema: { body } }, async () => ({ ok: true }));
  app.get('/v1/radar/nearby', { schema: { querystring: z.strictObject({}) } }, async () => ({}));
  app.post('/v1/radar/boom', async (request) => {
    // A 5xx whose message quotes the input, the worst case.
    throw new Error(`cannot place ${text(request.body)}`);
  });
  app.post('/v1/other', { schema: { body } }, async () => ({ ok: true }));
  return { app, lines, reported };
}

describe('radar route privacy (Phase 18, ADR 0070)', () => {
  it('recognises radar routes and nothing else', () => {
    for (const url of [
      '/v1/radar/position',
      '/v1/radar/nearby?lat=1',
      '/v1/me/radar-settings',
      '/v1/me/radar/private-zones/abc',
      'https://api.example.com/v1/radar/session',
    ]) {
      expect(isRadarUrl(url)).toBe(true);
    }
    for (const url of ['/v1/me/consents/radar', '/v1/radars', '/v1/me', '/v1/discovery/deck']) {
      expect(isRadarUrl(url)).toBe(false);
    }
    expect(pathOf('https://x.test/v1/radar/nearby?lat=1#a')).toBe('/v1/radar/nearby');
  });

  it('strings, wrong types and malformed values: the response, the logs and the report carry none of them', async () => {
    const { app, lines, reported } = build();
    const bodies = [
      { lat: '12.3456789123', lng: '77.9876543210' },
      { lat: 'LATSENTINEL', lng: 'LNGSENTINEL' },
      { lat: 12.3456789123, lng: '77.9876543210', extraZONESENTINEL: 'ZONESENTINEL' },
      { lat: [12.3456789123], lng: { v: 77.987654321 } },
      { lat: Number.POSITIVE_INFINITY, lng: null },
      { lat: 91.3456789123, lng: 77.987654321 },
      { lat: -12.3456789123, lng: 200.987654321 },
    ];
    for (const url of ['/v1/radar/position', '/v1/me/radar/private-zones']) {
      for (const body of bodies) {
        const method = url.endsWith('position') ? 'PUT' : 'POST';
        const res = await app.inject({
          method,
          url: `${url}?lat=12.3456789123&lng=77.9876543210`,
          payload: body,
        });
        expect(res.statusCode).toBe(400);
        const json = res.json();
        expect(json.error.code).toBe('VALIDATION_FAILED');
        // No field names, no input values, no zod detail at all.
        expect(json.error.details).toBeUndefined();
        for (const sentinel of SENTINELS) expect(res.body).not.toContain(sentinel);
      }
    }
    // Malformed JSON, and a query string on a GET, are as quiet.
    const broken = await app.inject({
      method: 'PUT',
      url: '/v1/radar/position?lat=12.3456789123',
      headers: { 'content-type': 'application/json' },
      payload: '{"lat": 12.3456789123, "lng": LNGSENTINEL',
    });
    expect(broken.statusCode).toBe(400);
    for (const sentinel of SENTINELS) expect(broken.body).not.toContain(sentinel);
    const get = await app.inject({
      method: 'GET',
      url: '/v1/radar/nearby?lat=12.3456789123&lng=77.9876543210',
    });
    for (const sentinel of SENTINELS) expect(get.body).not.toContain(sentinel);

    const logged = lines.join('');
    for (const sentinel of SENTINELS) expect(logged).not.toContain(sentinel);
    // Not even the URL or its query string is logged for a radar route.
    expect(logged).not.toContain('/v1/radar');
    expect(logged).not.toContain('private-zones');
    expect(reported).toHaveLength(0);
    await app.close();
  });

  it('other routes keep their request logging and validation detail', async () => {
    const { app, lines } = build();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/other',
      payload: { lat: 'x', lng: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details.issues.length).toBeGreaterThan(0);
    expect(lines.join('')).toContain('/v1/other');
    await app.close();
  });

  it('a 5xx on a radar route logs and reports the error type and stack, never its message', async () => {
    const { app, lines, reported } = build();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/radar/boom',
      payload: { lat: 12.3456789123, lng: 77.987654321, note: 'LATSENTINEL' },
    });
    expect(res.statusCode).toBe(500);
    for (const sentinel of SENTINELS) expect(res.body).not.toContain(sentinel);
    expect(reported).toHaveLength(1);
    const error = /** @type {Error} */ (reported[0]);
    expect(error.message).toBe('radar request failed');
    for (const sentinel of SENTINELS) {
      expect(`${error.message}${error.stack}`).not.toContain(sentinel);
      expect(lines.join('')).not.toContain(sentinel);
    }
    await app.close();
  });

  it('a Sentry event for a radar route keeps only the error, its stack and the path', () => {
    const event = {
      event_id: 'e1',
      message: 'bad lat LATSENTINEL',
      transaction: 'PUT /v1/radar/position',
      request: {
        url: 'https://api.test/v1/radar/position?lat=12.3456789123',
        method: 'PUT',
        data: '{"lat":"LATSENTINEL"}',
        query_string: 'lat=12.3456789123',
        headers: { authorization: 'Bearer x', 'content-length': '40' },
        cookies: { a: 'b' },
      },
      extra: { body: { lat: 'LATSENTINEL' }, raw: 'ZONESENTINEL' },
      contexts: { trace: { data: 'LNGSENTINEL' } },
      tags: { note: 'ZONESENTINEL' },
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'cannot read 77.9876543210',
            stacktrace: { frames: [{ filename: 'a.js' }] },
          },
        ],
      },
      breadcrumbs: [
        {
          category: 'http',
          data: { url: 'https://api.test/v1/radar/position?lat=1', body: 'LATSENTINEL' },
        },
        { category: 'console', message: 'LNGSENTINEL' },
      ],
    };
    const out = /** @type {any} */ (scrubErrorEvent(event));
    const dump = text(out);
    for (const sentinel of SENTINELS) expect(dump).not.toContain(sentinel);
    expect(out.request).toEqual({ url: '/v1/radar/position', method: 'PUT' });
    expect(out.breadcrumbs).toBeUndefined();
    expect(out.extra).toBeUndefined();
    expect(out.exception.values[0]).toEqual({
      type: 'TypeError',
      value: 'radar request failed',
      stacktrace: { frames: [{ filename: 'a.js' }] },
    });
  });

  it('breadcrumbs for radar routes are dropped; others pass', () => {
    expect(
      scrubBreadcrumb({ category: 'http', data: { url: '/v1/radar/nearby?lat=1' } }),
    ).toBeNull();
    expect(scrubBreadcrumb({ category: 'http', message: 'PUT /v1/me/radar-settings' })).toBeNull();
    const kept = { category: 'http', data: { url: '/v1/me' } };
    expect(scrubBreadcrumb(kept)).toBe(kept);
  });
});
