// @ts-check
import { afterEach, describe, expect, it } from 'vitest';
import { createRedis } from '../../src/platform/redis.js';

/**
 * Phase 27, Stage 5: REDIS_QUEUE_URL / REDIS_CACHE_URL / REDIS_SOCKET_URL each default to
 * REDIS_URL. Nothing here needs a live Redis: clients are inspected, then disconnected.
 */
describe('Redis split by use (Phase 27)', () => {
  /** @type {ReturnType<typeof createRedis>[]} */
  const made = [];
  afterEach(async () => {
    await Promise.all(made.splice(0).map((r) => r.quit()));
  });
  /** @param {Parameters<typeof createRedis>[0]} options */
  const make = (options) => {
    const r = createRedis(options);
    made.push(r);
    return r;
  };
  /** @param {any} client */
  const target = (client) => `${client.options.host}:${client.options.port}`;

  it('one URL: every use shares it, and socket emits reuse the command client', () => {
    const r = make({ url: 'redis://127.0.0.1:6390' });
    expect(target(r.command)).toBe('127.0.0.1:6390');
    expect(target(r.publisher)).toBe('127.0.0.1:6390');
    expect(r.socketCommand).toBe(r.command);
    expect(r.bullmq).toMatchObject({ host: '127.0.0.1', port: 6390 });
  });

  it('separate URLs: queues, caches and sockets each use their own Redis', () => {
    const r = make({
      url: 'redis://127.0.0.1:6390',
      queueUrl: 'redis://127.0.0.1:6391',
      cacheUrl: 'redis://127.0.0.1:6392',
      socketUrl: 'redis://127.0.0.1:6393',
    });
    expect(r.bullmq).toMatchObject({ host: '127.0.0.1', port: 6391 });
    expect(target(r.command)).toBe('127.0.0.1:6392');
    expect(target(r.publisher)).toBe('127.0.0.1:6393');
    expect(target(r.subscriber)).toBe('127.0.0.1:6393');
    expect(r.socketCommand).not.toBe(r.command);
    expect(target(r.socketCommand)).toBe('127.0.0.1:6393');
  });

  it('an unset one falls back to REDIS_URL', () => {
    const r = make({ url: 'redis://127.0.0.1:6390', queueUrl: 'redis://127.0.0.1:6391' });
    expect(r.bullmq).toMatchObject({ port: 6391 });
    expect(target(r.command)).toBe('127.0.0.1:6390');
    expect(r.socketCommand).toBe(r.command);
  });
});
