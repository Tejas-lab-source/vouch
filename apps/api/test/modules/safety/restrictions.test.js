// @ts-check
import { describe, expect, it } from 'vitest';
import { makeRestrictions } from '../../../src/modules/safety/application/restrictions.js';

/** An in-memory restriction store, a unit of work that records events, and a settable clock. */
function setup() {
  /** @type {Map<string, any>} */
  const rows = new Map();
  /** @type {{ name: string, payload: any }[]} */
  const events = [];
  let now = new Date('2026-12-01T10:00:00Z');
  let n = 0;
  const restrictions = {
    openFor: async (/** @type {string} */ userId, /** @type {string} */ feature) =>
      [...rows.values()].find((r) => r.userId === userId && r.feature === feature && !r.liftedAt) ??
      null,
    insert: async (/** @type {any} */ row) => void rows.set(row.id, { ...row }),
    addReports: async () => {},
    findForUpdate: async (/** @type {string} */ id) => (rows.has(id) ? { ...rows.get(id) } : null),
    find: async (/** @type {string} */ id) => rows.get(id) ?? null,
    reports: async () => [],
    lift: async (/** @type {string} */ id, /** @type {string} */ _by, /** @type {Date} */ at) => {
      const r = rows.get(id);
      r.liftedAt = at;
      if (r.review === 'pending') Object.assign(r, { review: 'lifted', reviewedAt: at });
    },
    keep: async (/** @type {string} */ id, /** @type {string} */ _by, /** @type {Date} */ at) =>
      void Object.assign(rows.get(id), { review: 'kept', reviewedAt: at }),
    expired: async (/** @type {Date} */ at) =>
      [...rows.values()].filter((r) => !r.liftedAt && r.expiresAt && r.expiresAt <= at),
    activeAmong: async (
      /** @type {readonly string[]} */ ids,
      /** @type {string} */ feature,
      /** @type {Date} */ at,
    ) =>
      [...rows.values()]
        .filter(
          (r) =>
            ids.includes(r.userId) &&
            r.feature === feature &&
            !r.liftedAt &&
            (!r.expiresAt || r.expiresAt > at),
        )
        .map((r) => r.userId),
  };
  const stores = /** @type {any} */ ({ restrictions });
  const emit = async (/** @type {any} */ def, /** @type {any} */ payload) =>
    void events.push({ name: def.name ?? def.type ?? String(def), payload });
  const uow = /** @type {any} */ ({ run: (/** @type {any} */ fn) => fn({ stores, emit }) });
  const service = makeRestrictions({
    uow,
    read: (fn) => fn(stores),
    identity: {
      getUsersByIds: async (/** @type {string[]} */ ids) =>
        ids.map((id) => ({ id, publicId: `pub-${id}` })),
    },
    clock: { now: () => now },
    newId: () => `r${++n}`,
  });
  return {
    service,
    rows,
    events,
    advance: (/** @type {number} */ ms) => (now = new Date(now.getTime() + ms)),
  };
}

const DAY = 86_400_000;
const base = /** @type {const} */ ({ feature: 'radar', reason: 'test', trigger: 'admin' });

describe('feature restrictions', () => {
  it('restricts one feature, rejects a second while in force, and lifts once', async () => {
    const { service, events } = setup();
    const made = await service.create({ ...base, userId: 'u1', source: 'admin', actorId: 'staff' });
    expect(made).toMatchObject({ userId: 'pub-u1', feature: 'radar', review: 'not_needed' });
    await expect(
      service.create({ ...base, userId: 'u1', source: 'admin', actorId: 'staff' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // A different feature for the same person is independent.
    await service.create({ ...base, feature: 'gossip', userId: 'u1', source: 'admin' });
    expect(await service.restrictedAmong(['u1', 'u2'], 'radar')).toEqual(['u1']);

    await service.lift(made.restrictionId, 'staff');
    await service.lift(made.restrictionId, 'staff');
    // One "restricted" event and exactly one "lifted" event, although it was lifted twice.
    const mine = events.filter((e) => e.payload?.restrictionId === made.restrictionId);
    expect(mine.map((e) => Boolean(e.payload.liftedAt))).toEqual([false, true]);
    expect(await service.restrictedAmong(['u1'], 'radar')).toEqual([]);
    expect(await service.restrictedAmong(['u1'], 'gossip')).toEqual(['u1']);
  });

  it('an end in the past is refused; an expired restriction stops applying and can be replaced', async () => {
    const { service, advance } = setup();
    await expect(
      service.create({ ...base, userId: 'u1', source: 'admin', expiresAt: '2026-11-30T00:00:00Z' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const first = await service.create({
      ...base,
      userId: 'u1',
      source: 'admin',
      expiresAt: '2026-12-02T10:00:00.000Z',
    });
    expect(await service.restrictedAmong(['u1'], 'radar')).toEqual(['u1']);
    advance(2 * DAY);
    // It no longer applies, even before the nightly job lifts it...
    expect(await service.restrictedAmong(['u1'], 'radar')).toEqual([]);
    // ...and a new one replaces it (the old one is lifted first).
    const second = await service.create({ ...base, userId: 'u1', source: 'admin' });
    expect((await service.get(first.restrictionId)).liftedAt).not.toBeNull();
    expect(await service.restrictedAmong(['u1'], 'radar')).toEqual(['u1']);
    expect(second.restrictionId).not.toBe(first.restrictionId);
  });

  it('the nightly job lifts only expired restrictions', async () => {
    const { service, advance } = setup();
    const short = await service.create({
      ...base,
      userId: 'u1',
      source: 'admin',
      expiresAt: '2026-12-01T12:00:00.000Z',
    });
    const open = await service.create({ ...base, userId: 'u2', source: 'admin' });
    advance(DAY);
    expect(await service.liftExpired()).toBe(1);
    expect((await service.get(short.restrictionId)).liftedAt).not.toBeNull();
    expect((await service.get(open.restrictionId)).liftedAt).toBeNull();
    expect(await service.liftExpired()).toBe(0);
  });

  it('automatic restrictions wait for review, never conflict, and keep or lift closes the review', async () => {
    const { service } = setup();
    const auto = await service.autoRestrict({ ...base, trigger: 'reports', userId: 'u1' });
    expect(auto?.review).toBe('pending');
    expect(await service.autoRestrict({ ...base, trigger: 'reports', userId: 'u1' })).toBeNull();
    const kept = await service.keep(/** @type {any} */ (auto).restrictionId, 'mod');
    expect(kept.review).toBe('kept');
    // Keeping again is a no-op; keeping a non-automatic one is a conflict.
    expect((await service.keep(/** @type {any} */ (auto).restrictionId, 'mod')).review).toBe(
      'kept',
    );
    const manual = await service.create({ ...base, userId: 'u2', source: 'admin' });
    await expect(service.keep(manual.restrictionId, 'mod')).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const other = await service.autoRestrict({ ...base, trigger: 'anomaly', userId: 'u3' });
    const lifted = await service.lift(/** @type {any} */ (other).restrictionId, 'mod');
    expect(lifted.review).toBe('lifted');
    await expect(service.lift('missing', 'mod')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
