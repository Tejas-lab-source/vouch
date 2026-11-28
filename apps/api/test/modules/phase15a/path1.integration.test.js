// @ts-check
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCandidateSource } from '../../../src/modules/discovery/adapters/pg/candidate-source.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

const OTHER_DOMAIN = 'southgate.example.edu';

/**
 * Phase 15A, Stage 2: Path 1 badges, "only my college" and graduation re-verification, on the
 * real stack (ADRs 0029 and 0038).
 */
describe('Path 1 trust (Phase 15A)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof createCandidateSource>} */
  let source;
  /** @type {any[]} */
  let people;

  beforeAll(async () => {
    b = await startBackend();
    const [{ cluster_id: clusterId }] = await b.infra
      .admin`SELECT cluster_id FROM platform.colleges WHERE id = ${COLLEGE_ID}`;
    await b.infra
      .admin`UPDATE platform.colleges SET short_name = 'Northfield' WHERE id = ${COLLEGE_ID}`;
    await b.infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
      VALUES ('01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e71', 'Southgate College of Arts, Pune', ${[OTHER_DOMAIN]}, ${clusterId}, 'Pune')`;
    source = createCandidateSource({ db: b.app.platform.db });
    const a = await b.signUp();
    const c = await b.signUp();
    const s = await b.signUp({ email: `p15-${randomUUID().slice(0, 8)}@${OTHER_DOMAIN}` });
    for (const user of [a, c, s]) await b.completeProfile(user);
    people = [a, c, s];
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const today = () => new Date();
  /** @param {any} user */
  const candidateIds = async (user) => {
    const viewer = /** @type {any} */ (await source.viewer(user.id, today()));
    return (await source.candidates(viewer, today(), 100)).map((c) => c.userId);
  };

  it('cards say how the student was verified, with the short college name', async () => {
    const [a, c] = people;
    await eventually(async () => {
      const deck = await b.call('GET', '/v1/deck', { token: a.token });
      return deck.body.cards?.find((/** @type {any} */ card) => card.userId === c.publicId) ?? null;
    }, WAIT_MS).then((card) => {
      expect(card).toMatchObject({ verification: 'college', collegeShortName: 'Northfield' });
    });
  });

  it('"only my college" (off by default) hides both ways, also from a deck built before', async () => {
    const [a, c, s] = people;
    expect((await b.call('GET', '/v1/me/profile', { token: a.token })).body.onlyMyCollege).toBe(
      false,
    );
    expect(await candidateIds(a)).toEqual(expect.arrayContaining([c.id, s.id]));
    const on = await b.call('PATCH', '/v1/me/profile', {
      token: a.token,
      body: { onlyMyCollege: true },
    });
    expect(on.body.onlyMyCollege).toBe(true);
    expect(await candidateIds(a)).toContain(c.id);
    expect(await candidateIds(a)).not.toContain(s.id);
    // The other college no longer sees A, even though A did not change anything for them.
    expect(await candidateIds(s)).not.toContain(a.id);
    expect(await candidateIds(s)).toContain(c.id);
    // Read time: a deck built earlier for S still drops A.
    const viewerS = /** @type {any} */ (await source.viewer(s.id, today()));
    expect([
      ...(await /** @type {NonNullable<typeof source.otherCollegeOnlyAmong>} */ (
        source.otherCollegeOnlyAmong
      )(viewerS, [a.id, c.id])),
    ]).toEqual([a.id]);
    await b.call('PATCH', '/v1/me/profile', { token: a.token, body: { onlyMyCollege: false } });
  });

  it('graduation: a lapsed year hides the profile until a college-email code confirms a new one', async () => {
    const [, c] = people;
    const me = await b.call('GET', '/v1/me/profile', { token: c.token });
    expect(me.body.graduation).toMatchObject({ gradYear: 2028, status: 'ok' });
    expect(
      (await b.call('POST', '/v1/me/grad-year', { token: c.token, body: { gradYear: 2029 } })).body
        .error.code,
    ).toBe('GRAD_YEAR_ALREADY_SET');

    // The year ended: the nightly job pauses the profile.
    await b.infra.admin`UPDATE identity.users SET grad_year = 2025 WHERE id = ${c.id}`;
    await b.app.platform.jobs.add('identity.graduationTick', {});
    await eventually(async () => {
      const profile = await b.call('GET', '/v1/me/profile', { token: c.token });
      return profile.body.status === 'hidden' ? profile : null;
    }, WAIT_MS).then((profile) => {
      expect(profile.body.graduation).toMatchObject({ status: 'lapsed', gradYear: 2025 });
    });
    expect(await candidateIds(people[0])).not.toContain(c.id);

    // Another college can't confirm; the same college can, with any of its addresses.
    const wrong = await b.call('POST', '/v1/me/reverify/otp', {
      token: c.token,
      body: { email: `x@${OTHER_DOMAIN}` },
    });
    expect(wrong.body.error.code).toBe('EMAIL_DOMAIN_NOT_ALLOWED');
    const address = `still.here.${c.id.slice(-6)}@northfield.example.edu`;
    expect(
      (await b.call('POST', '/v1/me/reverify/otp', { token: c.token, body: { email: address } }))
        .status,
    ).toBe(200);
    const code = b.mail.filter((m) => m.to === address).at(-1)?.code;
    const done = await b.call('POST', '/v1/me/reverify', {
      token: c.token,
      body: { email: address, code, gradYear: 2028 },
    });
    expect(done.body).toEqual({ gradYear: 2028, status: 'ok' });
    await eventually(async () => {
      const profile = await b.call('GET', '/v1/me/profile', { token: c.token });
      return profile.body.status === 'active' ? profile : null;
    }, WAIT_MS);
  });
});
