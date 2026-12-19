// @ts-check
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../../../src/platform/ids.js';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

/**
 * Phase 27, Stage 4: CHAT_RETENTION_DAYS. Unset, the nightly retention job never deletes
 * messages of open conversations; set, it deletes those older than the period, except where a
 * person in the conversation is under a legal hold.
 */

/**
 * One open conversation with an old message (400 days) and a new one, written directly as the
 * superuser with foreign keys off (synthetic rows only).
 * @param {string} adminUrl
 * @param {{ holdHigh?: boolean }} [options]  Put the second person under a legal hold.
 */
async function seedConversation(adminUrl, options = {}) {
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  const [low, high] = [uuidv7(), uuidv7()].sort();
  const ids = { conversation: uuidv7(), low, high };
  try {
    await sql.begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`INSERT INTO chat.conversations (id, match_id, user_low, user_high, last_seq, created_at)
        VALUES (${ids.conversation}, ${uuidv7()}, ${ids.low}, ${ids.high}, 2, now() - interval '400 days')`;
      await tx`INSERT INTO chat.messages (conversation_id, seq, sender_id, client_msg_id, body, created_at)
        VALUES (${ids.conversation}, 1, ${ids.low}, ${randomUUID()}, 'old', now() - interval '400 days'),
               (${ids.conversation}, 2, ${ids.high}, ${randomUUID()}, 'new', now() - interval '1 day')`;
      if (options.holdHigh) {
        await tx`INSERT INTO identity.legal_holds (id, user_id, reason, placed_by)
          VALUES (${uuidv7()}, ${ids.high}, 'test hold', ${uuidv7()})`;
      }
    });
  } finally {
    await sql.end();
  }
  return ids;
}

/** @param {any} b */
const runTick = async (b) => {
  const job = b.app.boot.jobs.find((/** @type {any} */ j) => j.name === 'chat.retentionTick');
  return job.handler({ data: {} });
};

/** @param {any} b @param {string} conversationId */
const bodies = async (b, conversationId) =>
  (
    await b.infra.admin`SELECT body FROM chat.messages WHERE conversation_id = ${conversationId}
      ORDER BY seq`
  ).map((/** @type {any} */ r) => r.body);

describe('chat retention days (Phase 27)', () => {
  describe('unset (the default)', () => {
    /** @type {any} */
    let b;
    beforeAll(async () => {
      b = await startBackend();
    }, HOOK_TIMEOUT_MS);
    afterAll(async () => {
      await b?.stop();
    }, HOOK_TIMEOUT_MS);

    it('keeps every message of an open conversation, however old', async () => {
      const ids = await seedConversation(b.infra.adminUrl);
      const result = await runTick(b);
      expect(result.aged).toBe(0);
      expect(await bodies(b, ids.conversation)).toEqual(['old', 'new']);
    });
  });

  describe('set to 365 days', () => {
    /** @type {any} */
    let b;
    beforeAll(async () => {
      b = await startBackend({ CHAT_RETENTION_DAYS: '365' });
    }, HOOK_TIMEOUT_MS);
    afterAll(async () => {
      await b?.stop();
    }, HOOK_TIMEOUT_MS);

    it('deletes messages older than the period and keeps newer ones', async () => {
      const ids = await seedConversation(b.infra.adminUrl);
      const result = await runTick(b);
      expect(result.aged).toBeGreaterThanOrEqual(1);
      expect(await bodies(b, ids.conversation)).toEqual(['new']);
    });

    it('keeps the messages of a conversation where a person is under a legal hold', async () => {
      const ids = await seedConversation(b.infra.adminUrl, { holdHigh: true });
      await runTick(b);
      expect(await bodies(b, ids.conversation)).toEqual(['old', 'new']);
    });
  });
});
