// @ts-check
/**
 * Phase 17 load note: how much Redis memory one student's learning data takes. Writes N synthetic
 * students through the real taste store (the Lua update, a 60-feature counter set, the swipe
 * window, the summary) into an empty Redis and reports MEMORY USAGE per key kind.
 * Usage: REDIS_URL=redis://127.0.0.1:56379 node scripts/redis-memory-per-student.js [students=200]
 */
import { Redis } from 'ioredis';
import { createTasteStore } from '../src/modules/discovery/adapters/redis/taste-store.js';
import { summarise } from '../src/modules/discovery/domain/taste.js';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:56379');
const n = Number(process.argv[2] ?? 200);
const store = createTasteStore({ redis, ttlSeconds: 60 * 86_400, threshold: 0.8 });
await redis.flushall();
const features = Array.from({ length: 60 }, (_, i) => (i < 25 ? `i:${i}` : `ls:f${i}:v${i % 3}`));
for (let s = 0; s < n; s += 1) {
  const uid = `00000000-0000-7000-8000-${String(s).padStart(12, '0')}`;
  await store.restore(uid, []);
  for (let swipe = 0; swipe < 150; swipe += 1) {
    const picked = features.filter((_, i) => (i + swipe) % 4 === 0);
    const pairs = new Map(picked.map((f) => [f, 1]));
    pairs.set('_', 1);
    await store.update(uid, 's', [...pairs]);
    await store.update(uid, swipe % 3 === 0 ? 'l' : 'p', swipe % 3 === 0 ? [...pairs] : []);
  }
  const counters = await store.counters(uid);
  if (counters) await store.putSummary(uid, summarise(counters));
}
const sample = `00000000-0000-7000-8000-${String(0).padStart(12, '0')}`;
const usage = async (/** @type {string} */ key) => Number(await redis.call('MEMORY', 'USAGE', key));
const out = {
  students: n,
  counterHashBytes: await usage(`discovery:taste:${sample}`),
  windowBytes: await usage(`discovery:tastewin:${sample}`),
  summaryBytes: await usage(`discovery:tastesum:${sample}`),
  counterFields: await redis.hlen(`discovery:taste:${sample}`),
};
process.stdout.write(`${JSON.stringify(out)}\n`);
redis.disconnect();
