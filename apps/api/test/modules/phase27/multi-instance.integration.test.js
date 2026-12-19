// @ts-check
import { randomUUID } from 'node:crypto';
import { JOBS } from '@vouch/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { collect, startBackend } from '../phase10/harness.js';

/**
 * Phase 27, Stage 6: several API instances behind one load balancer. Instance 1 is the harness
 * runtime (`all`); instance 2 is a `serve` runtime (HTTP and sockets, no workers), as production
 * runs it; instance 3 is a second `worker`. All share Postgres and Redis and nothing else.
 */
describe('multi-instance readiness (Phase 27)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {Awaited<ReturnType<Awaited<ReturnType<typeof startBackend>>['startInstance']>>} */
  let second;
  /** @type {Awaited<ReturnType<Awaited<ReturnType<typeof startBackend>>['startInstance']>>} */
  let worker;
  let adminToken = '';

  beforeAll(async () => {
    b = await startBackend();
    second = await b.startInstance({ ROLE: 'serve' });
    worker = await b.startInstance({ ROLE: 'worker' });
    adminToken = await (await b.createStaff('admin')).login();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  it('a message sent through instance 1 reaches sockets on instance 2 (Redis adapter)', async () => {
    const [asha, kabir] = [await b.signUp(), await b.signUp()];
    const matchId = await b.match(asha, kabir);
    const sender = await b.socket(asha.token);
    const recipient = await second.socket(kabir.token);
    const senderOtherDevice = await second.socket(asha.token);
    const inbox = collect(recipient, 'message.new');
    const echo = collect(senderOtherDevice, 'message.new');
    const ack = await sender.emitWithAck('message.send', {
      conversationId: matchId,
      clientMsgId: randomUUID(),
      kind: 'text',
      body: 'across instances',
    });
    expect(ack.ok).toBe(true);
    await expect.poll(() => inbox.length, { timeout: 20_000 }).toBe(1);
    await expect.poll(() => echo.length, { timeout: 20_000 }).toBe(1);
    expect(inbox[0]).toMatchObject({ conversationId: matchId, body: 'across instances' });
    // History reads the same through either instance.
    const history = await second.call('GET', `/v1/conversations/${matchId}/messages`, {
      token: kabir.token,
    });
    expect(history.body.items.map((/** @type {any} */ m) => m.body)).toEqual(['across instances']);
    for (const s of [sender, recipient, senderOtherDevice]) s.disconnect();
  });

  it('a block made on instance 2 closes the chat for sockets on instance 1 and refuses sends there', async () => {
    const [asha, kabir] = [await b.signUp(), await b.signUp()];
    const matchId = await b.match(asha, kabir);
    const kabirSocket = await b.socket(kabir.token);
    const closed = collect(kabirSocket, 'conversation.closed');
    const blocked = await second.call('POST', '/v1/blocks', {
      token: asha.token,
      body: { targetId: kabir.publicId },
    });
    expect(blocked.status).toBeLessThan(300);
    await expect.poll(() => closed.length, { timeout: 20_000 }).toBe(1);
    const ack = await kabirSocket.emitWithAck('message.send', {
      conversationId: matchId,
      clientMsgId: randomUUID(),
      kind: 'text',
      body: 'still there?',
    });
    expect(ack.ok).toBe(false);
    kabirSocket.disconnect();
  });

  it('a flag saved on instance 1 is seen at once on instance 2, and its audit entry is written once', async () => {
    const user = await b.signUp();
    const socket = await second.socket(user.token);
    const changed = collect(socket, 'config.changed');
    // Warm instance 2's view first, so a stale cache would show.
    const before = await second.call('GET', '/v1/config', { token: user.token });
    expect(before.body.flags['p27.multi']).toBeUndefined();
    const put = await b.call('PUT', '/v1/admin/flags/p27.multi', {
      token: adminToken,
      body: { enabled: true, rules: [] },
    });
    expect(put.status).toBe(200);
    await expect.poll(() => changed.length, { timeout: 20_000 }).toBeGreaterThan(0);
    const after = await second.call('GET', '/v1/config', { token: user.token });
    expect(after.body.flags['p27.multi']).toBe(true);
    // Two relays and two sets of consumers run (instance 1 and the worker), yet the change is
    // broadcast once and audited once.
    const audit = () =>
      b.infra.admin`SELECT count(*)::int AS n FROM admin.audit_log WHERE target_id = 'p27.multi'`;
    await expect.poll(async () => (await audit())[0].n, { timeout: 20_000 }).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect((await audit())[0].n).toBe(1);
    expect(changed.length).toBe(1);
    socket.disconnect();
  });

  it('two worker runtimes register each scheduled job once', async () => {
    const queues = [...new Set(Object.values(JOBS).map((j) => j.queue))];
    /** @type {string[]} */
    const ids = [];
    for (const name of queues) {
      const schedulers = await worker.platform.jobs.queue(name).getJobSchedulers(0, -1);
      ids.push(...schedulers.map((s) => /** @type {string} */ (s.key ?? s.id)));
    }
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
