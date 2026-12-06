// @ts-check
/**
 * Load test only: queues a first deck build for every active student and waits until the decks
 * exist, as `profile.onboarded.v1` does for real students (Phase 17, Stage 0). Without it the
 * synthetic students (created by SQL) would all be served the cold deck at once.
 * Usage: DATABASE_URL=… REDIS_URL=… node scripts/load-warm.js
 */
import { Redis } from 'ioredis';
import postgres from 'postgres';
import { createJobs } from '../src/platform/jobs.js';
import { createRedis } from '../src/platform/redis.js';
import pino from 'pino';

const env = process.env;
if (!env.DATABASE_URL || !env.REDIS_URL) throw new Error('DATABASE_URL and REDIS_URL are required');
if (env.DEPLOY_ENV === 'production' || env.DEPLOY_ENV === 'staging') {
  throw new Error('never run the load preparation against a deployed environment');
}
const sql = postgres(env.DATABASE_URL, { max: 1 });
const redis = createRedis({ url: env.REDIS_URL });
const jobs = createJobs({ connection: redis.bullmq, logger: pino({ level: 'silent' }) });
const check = new Redis(env.REDIS_URL);
const ids = (
  await sql`SELECT u.id FROM identity.users u JOIN profiles.profiles p ON p.user_id = u.id
    WHERE u.status = 'active' ORDER BY u.id LIMIT ${Number(env.WARM_LIMIT ?? 1_000_000)}`
).map((r) => r.id);
for (const userId of ids) {
  await jobs.add(
    'discovery.buildDeck',
    { userId, reason: 'initial' },
    { jobId: `deck-${userId}`, priority: 1, removeOnComplete: true, removeOnFail: true },
  );
}
const deadline = Date.now() + Number(env.WARM_TIMEOUT_S ?? 300) * 1000;
let ready = 0;
while (Date.now() < deadline) {
  ready = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const batch = check.pipeline();
    for (const id of ids.slice(i, i + 200)) batch.exists(`discovery:deck:${id}`);
    ready += (await batch.exec())?.filter(([, n]) => n === 1).length ?? 0;
  }
  if (ready >= ids.length * 0.98) break;
  await new Promise((r) => setTimeout(r, 1000));
}
process.stdout.write(`warmed ${ready} of ${ids.length} decks\n`);
await jobs.close();
check.disconnect();
await redis.quit();
await sql.end();
