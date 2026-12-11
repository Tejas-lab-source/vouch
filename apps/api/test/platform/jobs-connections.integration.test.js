// @ts-check
import { startTestContainers } from '@vouch/config/test/containers';
import { Redis } from 'ioredis';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createJobs } from '../../src/platform/jobs.js';
import { HOOK_TIMEOUT_MS } from './helpers.js';

/**
 * The free Key Value plan allows few connections, and during a deploy the old and new instance
 * are both connected. Every queue and worker shares one connection; only each worker's blocking
 * read has its own.
 */
describe('job runner Redis connections', () => {
  /** @type {Awaited<ReturnType<typeof startTestContainers>> | undefined} */
  let containers;
  /** @type {string} */
  let redisUrl;

  beforeAll(async () => {
    redisUrl = process.env.JOBS_TEST_REDIS_URL ?? '';
    if (!redisUrl) {
      containers = await startTestContainers();
      redisUrl = containers.redisUrl;
    }
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await containers?.stop();
  });

  it('opens one shared connection plus one blocking connection per worker', async () => {
    const probe = new Redis(redisUrl);
    /** Connected clients other than the probe itself. */
    const others = async () =>
      Number(/connected_clients:(\d+)/.exec(await probe.info('clients'))?.[1] ?? 0) - 1;
    const before = await others();

    const { hostname, port } = new URL(redisUrl);
    const jobs = createJobs({
      connection: { host: hostname, port: Number(port), maxRetriesPerRequest: null },
      logger: pino({ level: 'silent' }),
      prefix: `conn-test-${Date.now()}`,
    });
    const queues = ['fast', 'bulk', 'media', 'external', 'evt.a', 'evt.b', 'evt.c'];
    const workers = queues.map((queue) => jobs.process(queue, { noop: async () => null }));
    for (const queue of queues) await jobs.queue(queue).waitUntilReady();
    await Promise.all(workers.map((worker) => worker.waitUntilReady()));
    // Let the workers' blocking connections open.
    await new Promise((resolve) => setTimeout(resolve, 500));

    const opened = (await others()) - before;
    expect(opened).toBeLessThanOrEqual(1 + workers.length);

    await jobs.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await others()).toBe(before);
    await probe.quit();
  });
});
