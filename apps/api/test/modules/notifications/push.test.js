// @ts-check
import { describe, expect, it } from 'vitest';
import { makePrefs } from '../../../src/modules/notifications/application/prefs.js';
import { makePush, pairKey } from '../../../src/modules/notifications/application/push.js';
import { V1_TEMPLATES } from '../../../src/modules/notifications/domain/templates.js';

/**
 * Phase 27, Stage 8: the push decision and fan-out with in-memory fakes. Each queued push is one
 * delivery row; a preference that is off, quiet hours or batching suppress it (security notices
 * ignore preferences and quiet hours); a sent push reaches every signed-in device.
 */
function setup({ now = new Date('2026-12-01T06:00:00Z'), tokens = ['t1', 't2'] } = {}) {
  /** @type {Map<string, any>} */
  const prefs = new Map();
  /** @type {Map<string, any>} */
  const deliveries = new Map();
  /** @type {{ name: string, data: any, opts?: any }[]} */
  const jobs = [];
  /** @type {Map<string, string>} */
  const kv = new Map();
  /** @type {any[][]} */
  const sent = [];
  /** @type {string[]} */
  const removed = [];
  let n = 0;
  const stores = {
    prefs: {
      find: async (/** @type {string} */ id) => prefs.get(id) ?? null,
      upsert: async (/** @type {string} */ id, /** @type {any} */ p) =>
        void prefs.set(id, {
          pushMatches: p.pushMatches,
          pushMessages: p.pushMessages,
          pushLikesDigest: p.pushLikesDigest,
          pushUpdates: p.pushUpdates ?? false,
          quietStartMinute: p.quietHours?.startMinute ?? null,
          quietEndMinute: p.quietHours?.endMinute ?? null,
          timezone: p.timezone,
        }),
    },
    deliveries: {
      insert: async (/** @type {any} */ row) => {
        if ([...deliveries.values()].some((d) => d.dedupeKey === row.dedupeKey)) return false;
        deliveries.set(row.id, { ...row });
        return true;
      },
      find: async (/** @type {string} */ id) => deliveries.get(id) ?? null,
      finish: async (/** @type {string} */ id, /** @type {any} */ f) =>
        void Object.assign(deliveries.get(id), { status: f.status, errorCode: f.errorCode }),
    },
  };
  const deps = /** @type {any} */ ({
    uow: { run: (/** @type {any} */ fn) => fn({ stores }) },
    read: (/** @type {any} */ fn) => fn(stores),
    templates: new Map(V1_TEMPLATES.map((t) => [t.name, t])),
    push: {
      send: async (/** @type {any[]} */ messages) => {
        sent.push(messages);
        return messages.map((m, i) =>
          m.token === 'gone'
            ? { token: m.token, error: 'DeviceNotRegistered' }
            : { token: m.token, ticketId: `k${sent.length}-${i}` },
        );
      },
      receipts: async () => new Map(),
    },
    identity: {
      pushTokensOf: async () => tokens,
      removePushToken: async (/** @type {string} */ t) => (removed.push(t), 1),
    },
    jobs: {
      add: async (/** @type {string} */ name, /** @type {any} */ data, /** @type {any} */ opts) =>
        void jobs.push({ name, data, opts }),
    },
    redis: {
      exists: async (/** @type {string} */ k) => (kv.has(k) ? 1 : 0),
      set: async (/** @type {string} */ k, /** @type {string} */ v) => void kv.set(k, v),
      get: async (/** @type {string} */ k) => kv.get(k) ?? null,
    },
    clock: { now: () => now },
    newId: () => `d${++n}`,
    logger: { info: () => {} },
  });
  const pushes = makePush(deps);
  return { pushes, deps, prefs: stores.prefs, deliveries, jobs, sent, removed, kv };
}

const msg = (/** @type {string} */ key, extra = {}) => ({
  userId: 'u1',
  template: 'message.new',
  params: { conversationId: 'c1' },
  dedupeKey: key,
  ...extra,
});

describe('notification decisions', () => {
  it('defaults: a push is queued; a redelivered event is a duplicate', async () => {
    const { pushes, jobs, deliveries } = setup();
    expect(await pushes.queue(msg('m1'))).toBe('queued');
    expect(await pushes.queue(msg('m1'))).toBe('duplicate');
    expect(jobs.map((j) => j.name)).toEqual(['notifications.sendPush']);
    expect([...deliveries.values()].map((d) => d.status)).toEqual(['queued']);
  });

  it('a preference that is off, quiet hours and batching suppress it and say why', async () => {
    const { pushes, prefs, deliveries, jobs } = setup();
    // 06:00 UTC is 11:30 in Kolkata: quiet 11:00–12:00 covers it.
    await prefs.upsert('u1', {
      pushMatches: true,
      pushMessages: false,
      pushLikesDigest: true,
      quietHours: { startMinute: 660, endMinute: 720 },
      timezone: 'Asia/Kolkata',
    });
    expect(await pushes.queue(msg('a'))).toBe('suppressed');
    expect(
      await pushes.queue({ ...msg('b'), template: 'match.new', params: { matchId: 'x' } }),
    ).toBe('suppressed');
    expect(await pushes.queue(msg('c', { userId: 'u2', batched: true }))).toBe('suppressed');
    expect([...deliveries.values()].map((d) => d.errorCode)).toEqual([
      'preference',
      'quiet_hours',
      'batched',
    ]);
    // A security notice ignores both the preference and quiet hours.
    expect(
      await pushes.queue({
        userId: 'u1',
        template: 'security.new_sign_in',
        params: {},
        dedupeKey: 's',
      }),
    ).toBe('queued');
    expect(jobs).toHaveLength(1);
  });

  it('outside quiet hours in the user’s own time zone the push goes out', async () => {
    const { pushes, prefs } = setup();
    await prefs.upsert('u1', {
      pushMatches: true,
      pushMessages: true,
      pushLikesDigest: true,
      quietHours: { startMinute: 660, endMinute: 720 },
      timezone: 'UTC', // 06:00 locally
    });
    expect(await pushes.queue(msg('a'))).toBe('queued');
  });

  it('an unknown template is a programming error', async () => {
    const { pushes } = setup();
    await expect(pushes.queue({ ...msg('x'), template: 'nope' })).rejects.toThrow(/unknown/);
  });
});

describe('Phase 33 defaults', () => {
  it('only matches and messages are on by default; security and safety always go; the rest wait for "Other updates"', async () => {
    const { pushes, deliveries } = setup();
    /** @param {string} template @param {string} key */
    const q = (template, key) =>
      pushes.queue({ userId: 'fresh', template, params: {}, dedupeKey: key });
    expect(await q('security.new_sign_in', 'a')).toBe('queued');
    expect(await q('safety.warning', 'b')).toBe('queued');
    expect(await q('verification.request', 'c')).toBe('queued');
    expect(await q('graduation.reminder', 'd')).toBe('suppressed');
    expect(await q('profile.cover_missing', 'e')).toBe('suppressed');
    expect(await q('club.grant_expiring', 'f')).toBe('suppressed');
    expect(await q('likes.digest', 'g')).toBe('suppressed');
    expect(
      [...deliveries.values()].filter((d) => d.status === 'suppressed').map((d) => d.errorCode),
    ).toEqual(['preference', 'preference', 'preference', 'preference']);
  });
});

describe('notification fan-out', () => {
  it('one push reaches every device; a dead token is removed; receipts are checked later', async () => {
    const { pushes, jobs, sent, removed, deliveries } = setup({ tokens: ['t1', 'gone', 't3'] });
    await pushes.queue(msg('m1', { from: 'u9' }));
    const job = jobs[0].data;
    expect(job.params.from).toBe('u9');
    expect(await pushes.send(job)).toBe('sent');
    expect(sent).toHaveLength(1);
    expect(sent[0].map((m) => m.token)).toEqual(['t1', 'gone', 't3']);
    // The other user's id is never rendered into the push.
    expect(JSON.stringify(sent[0])).not.toContain('u9');
    expect(removed).toEqual(['gone']);
    expect(jobs.map((j) => j.name)).toEqual([
      'notifications.sendPush',
      'notifications.checkReceipts',
    ]);
    expect(jobs[1].data.ticketIds).toHaveLength(2);
    expect(deliveries.get(job.deliveryId).status).toBe('sent');
    // Running the job again sends nothing more.
    expect(await pushes.send(job)).toBe('finished');
    expect(sent).toHaveLength(1);
  });

  it('a block between the pair cancels a queued push; no device means failed', async () => {
    const blocked = setup();
    await blocked.pushes.queue(msg('m1', { from: 'u9' }));
    await blocked.pushes.cancelBetween('u9', 'u1');
    expect(blocked.kv.has(pairKey('u1', 'u9'))).toBe(true);
    expect(await blocked.pushes.send(blocked.jobs[0].data)).toBe('cancelled');
    expect(blocked.sent).toEqual([]);

    const none = setup({ tokens: [] });
    await none.pushes.queue(msg('m1'));
    expect(await none.pushes.send(none.jobs[0].data)).toBe('failed');
    expect([...none.deliveries.values()][0].errorCode).toBe('no_device');
  });

  it('the likes digest is one push per user per day, in batches, a count and never who', async () => {
    const { pushes, deps, jobs, deliveries } = setup();
    const users = Array.from({ length: 501 }, (_, i) => ({
      userId: `u${String(i).padStart(3, '0')}`,
      likes: i + 1,
    }));
    /** @type {any[]} */
    const pages = [];
    const prefsApi = makePrefs({
      ...deps,
      ...pushes,
      useCase: (/** @type {string} */ _n, /** @type {any} */ fn) => fn,
      matching: {
        pendingLikes: async (/** @type {any} */ q) => {
          pages.push(q);
          const from = q.afterId ? users.findIndex((u) => u.userId === q.afterId) + 1 : 0;
          return users.slice(from, from + q.limit);
        },
      },
    });
    // Phase 33: the likes digest is off until the person turns it on.
    expect(await prefsApi.likesDigest()).toEqual({ queued: 0 });
    deliveries.clear();
    for (const u of users) {
      await deps.uow.run((/** @type {any} */ { stores }) =>
        stores.prefs.upsert(u.userId, {
          pushMatches: true,
          pushMessages: true,
          pushLikesDigest: true,
          quietHours: null,
          timezone: 'Asia/Kolkata',
        }),
      );
    }
    pages.length = 0;
    expect(await prefsApi.likesDigest()).toEqual({ queued: 501 });
    expect(pages.map((p) => p.afterId)).toEqual([null, 'u499']);
    expect(await prefsApi.likesDigest()).toEqual({ queued: 0 });
    expect(deliveries.size).toBe(501);
    expect(jobs[0].data).toMatchObject({ template: 'likes.digest', params: { count: '1' } });
  });
});
