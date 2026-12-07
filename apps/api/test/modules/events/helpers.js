// @ts-check
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';

/** Test settings: Events on (all three tiers), roomy limits, no waiting period for new accounts. */
export const EVENTS_ENV = {
  EVENTS_ENABLED: 'true',
  EVENTS_PRIVATE_VENUES_ENABLED: 'true',
  EVENTS_TRIPS_ENABLED: 'true',
  EVENTS_MIN_ACCOUNT_AGE_DAYS: '0',
  EVENTS_GOOD_STANDING_DAYS: '0',
  EVENTS_PROBATION_EVENTS: '1',
  EVENTS_CREATE_PER_DAY: '50',
  EVENTS_JOIN_PER_DAY: '200',
  EVENTS_EMERGENCY_NUMBERS: 'Police:112,Women helpline:1091',
  RATE_LIMIT_USER_MINUTE: '6000',
  REPORTER_MIN_ACCOUNT_DAYS: '0',
};

const HOUR = 3_600_000;

/**
 * Helpers shared by the Events integration tests.
 * @param {Awaited<ReturnType<typeof import('../phase10/harness.js').startBackend>>} b
 */
export function eventsHelpers(b) {
  const sql = b.infra.admin;
  /** @type {string | undefined} */
  let localityId;
  /** @type {{ token: string } | undefined} */
  let staff;

  /** The one locality the tests use. */
  async function locality() {
    if (!localityId) {
      const id = String(b.app.platform.newId());
      await sql`INSERT INTO events.localities (id, city, name) VALUES (${id}, 'Pune', 'Kothrud')`;
      localityId = id;
    }
    return localityId;
  }

  async function staffToken() {
    if (!staff) {
      const s = await b.createStaff('admin');
      staff = { token: await s.login() };
    }
    return staff.token;
  }

  /**
   * A signed-up person with a complete profile, a verified phone and a passed face check.
   * @param {{ name?: string, gender?: number, interestedIn?: number[] }} [opts]
   */
  async function person({ name = 'Asha', gender, interestedIn } = {}) {
    const user = await b.signUp();
    await b.completeProfile(user, {
      name,
      ...(gender === undefined ? {} : { gender }),
      ...(interestedIn ? { interestedIn } : {}),
    });
    await sql`UPDATE identity.users SET phone_verified_at = now() WHERE id = ${user.id}`;
    await sql`INSERT INTO safety.face_checks (id, user_id, session_id, status, completed_at)
      VALUES (${randomUUID()}, ${user.id}, ${randomUUID()}, 'passed', now())`;
    return user;
  }

  /** @param {{ token: string }} user @param {Record<string, unknown>} [over] */
  const apply = (user, over = {}) =>
    b.call('POST', '/v1/me/host-application', {
      token: user.token,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        hostType: 'student_host',
        bio: 'I run the chai club.',
        categories: ['chai_meetup', 'badminton', 'house_party', 'farmhouse_party'],
        agreementVersion: '2026-12-draft',
        accepted: true,
        ...over,
      },
    });

  /** @param {string} id @param {Record<string, unknown>} body */
  const decideApplication = async (id, body) =>
    b.call('POST', `/v1/admin/events/host-applications/${id}/decision`, {
      token: await staffToken(),
      headers: { 'idempotency-key': randomUUID() },
      body,
    });

  /** A person who is an approved student host. @param {Parameters<typeof person>[0]} [opts] @param {Record<string, unknown>} [over] */
  async function host(opts, over = {}) {
    const user = await person(opts);
    const applied = await apply(user, over);
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    const decided = await decideApplication(applied.body.applicationId, { decision: 'approve' });
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    return user;
  }

  /** An event input; a public chai meetup starting in `startsInHours`. @param {Record<string, unknown>} [over] */
  async function input(over = {}) {
    const start = new Date(Date.now() + 48 * HOUR);
    return {
      title: 'Evening chai',
      category: 'chai_meetup',
      description: 'Tea and talk after classes.',
      rules: 'Be kind. Clean up after yourself.',
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 2 * HOUR).toISOString(),
      venueType: 'public',
      localityId: await locality(),
      address: 'Chai Tapri, FC Road gate 2',
      capacity: 6,
      cost: { kind: 'free', amountInr: null },
      alcohol: false,
      minAge: null,
      womenOnly: false,
      audience: 'all',
      autoApprove: false,
      coverUploadId: null,
      ...over,
    };
  }

  /** @param {{ token: string }} user @param {Record<string, unknown>} [over] */
  async function create(user, over = {}) {
    const eventId = b.app.platform.newId();
    const res = await b.call('POST', '/v1/events', {
      token: user.token,
      headers: { 'idempotency-key': eventId },
      body: { eventId, event: await input(over) },
    });
    return { eventId, res };
  }

  /** An approved event. Probation: the first event is held, so approve it as staff. @param {{ token: string }} user @param {Record<string, unknown>} [over] */
  async function liveEvent(user, over = {}) {
    const { eventId, res } = await create(user, over);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    if (res.body.status !== 'live') {
      const ok = await b.call('POST', `/v1/admin/events/${eventId}/decision`, {
        token: await staffToken(),
        headers: { 'idempotency-key': randomUUID() },
        body: { decision: 'approve' },
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    }
    return eventId;
  }

  /** @param {{ token: string }} user @param {string} eventId @param {Record<string, unknown>} [body] */
  const join = (user, eventId, body = {}) =>
    b.call('POST', `/v1/events/${eventId}/join`, {
      token: user.token,
      headers: { 'idempotency-key': randomUUID() },
      body,
    });

  /** @param {{ token: string }} hostUser @param {string} eventId @param {string[]} userIds @param {'approve' | 'decline'} decision */
  const decide = (hostUser, eventId, userIds, decision = 'approve') =>
    b.call('POST', `/v1/events/${eventId}/requests/decision`, {
      token: hostUser.token,
      headers: { 'idempotency-key': randomUUID() },
      body: { userIds, decision },
    });

  /** @param {{ token: string }} user @param {string} eventId */
  const address = (user, eventId) =>
    b.call('GET', `/v1/events/${eventId}/address`, { token: user.token });

  /** Moves an event so it starts `hours` from now. @param {string} eventId @param {number} hours */
  const startIn = (eventId, hours) =>
    sql`UPDATE events.events SET starts_at = now() + ${hours} * interval '1 hour',
      ends_at = now() + (${hours} + 2) * interval '1 hour' WHERE id = ${eventId}`;

  return {
    sql,
    locality,
    person,
    host,
    apply,
    decideApplication,
    staffToken,
    input,
    create,
    liveEvent,
    join,
    decide,
    address,
    startIn,
  };
}
