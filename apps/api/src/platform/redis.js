// @ts-check
import { Redis } from 'ioredis';

const CONNECT_TIMEOUT_MS = 5_000;
const COMMAND_TIMEOUT_MS = 2_000;

/**
 * @typedef {object} RedisClients
 * @property {Redis} command  General commands (cache, flags, idempotency, rate limits).
 * @property {Redis} publisher  Socket.IO adapter publisher (used from Phase 9; connects lazily).
 * @property {Redis} subscriber  Socket.IO adapter subscriber (used from Phase 9; connects lazily).
 * @property {Redis} socketCommand  Server-side socket emits (`PUBLISH` to the adapter's channels).
 *   The same client as `command` unless a separate socket Redis is configured.
 * @property {import('bullmq').ConnectionOptions} bullmq  Options for BullMQ's own connections.
 * @property {() => Promise<void>} ping  Pings every distinct Redis in use (readiness).
 * @property {() => Promise<void>} quit  Closes every connection.
 */

const bounded = {
  connectTimeout: CONNECT_TIMEOUT_MS,
  commandTimeout: COMMAND_TIMEOUT_MS,
  maxRetriesPerRequest: 1,
  lazyConnect: false,
};

/**
 * Creates the Redis clients. Redis is disposable state: nothing here is a source of truth.
 * The command client bounds every command (2 s timeout, one retry), so when Redis is down
 * callers and readiness see errors within seconds instead of hanging requests.
 *
 * Phase 27 (docs/ops/redis.md): queues, caches and sockets can each use their own Redis
 * (`queueUrl`, `cacheUrl`, `socketUrl`); each defaults to `url`, so with one instance the clients
 * and connections are exactly as before.
 * @param {{ url: string, queueUrl?: string, cacheUrl?: string, socketUrl?: string }} options
 * @returns {RedisClients}
 */
export function createRedis({ url, queueUrl, cacheUrl, socketUrl }) {
  const cache = cacheUrl ?? url;
  const socket = socketUrl ?? url;
  const queue = queueUrl ?? url;
  const command = new Redis(cache, bounded);
  const lazy = { connectTimeout: CONNECT_TIMEOUT_MS, lazyConnect: true };
  const publisher = new Redis(socket, lazy);
  const subscriber = new Redis(socket, lazy);
  // Socket emits go to the Redis the adapter listens on; a separate bounded client only when that
  // is not the cache Redis.
  const socketCommand = socket === cache ? command : new Redis(socket, bounded);
  const clients = [...new Set([command, publisher, subscriber, socketCommand])];
  // Absorb connection errors; readiness reports them and ioredis keeps reconnecting.
  for (const client of clients) client.on('error', () => {});
  // Readiness pings the cache Redis, plus the socket and queue ones when they are separate.
  const queueProbe = queue === cache || queue === socket ? null : new Redis(queue, bounded);
  queueProbe?.on('error', () => {});

  const { hostname, port, password, username, pathname, protocol } = new URL(queue);
  /** @type {import('bullmq').ConnectionOptions} */
  const bullmq = {
    host: hostname,
    port: Number(port || 6379),
    ...(username ? { username: decodeURIComponent(username) } : {}),
    ...(password ? { password: decodeURIComponent(password) } : {}),
    db: Number(pathname.slice(1) || 0),
    ...(protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    connectTimeout: CONNECT_TIMEOUT_MS,
  };

  const probes = [command, socketCommand === command ? null : socketCommand, queueProbe].filter(
    (c) => c !== null,
  );

  return {
    command,
    publisher,
    subscriber,
    socketCommand,
    bullmq,
    ping: async () => {
      await Promise.all(probes.map((client) => client.ping()));
    },
    quit: async () => {
      await Promise.allSettled(
        [...clients, ...(queueProbe ? [queueProbe] : [])].map((client) =>
          client.status === 'wait' || client.status === 'end' ? client.disconnect() : client.quit(),
        ),
      );
    },
  };
}
