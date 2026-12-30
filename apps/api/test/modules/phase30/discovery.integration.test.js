// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCandidateSource } from '../../../src/modules/discovery/adapters/pg/candidate-source.js';
import { eventually, HOOK_TIMEOUT_MS } from '../../platform/helpers.js';
import { startBackend, WAIT_MS , FACE_NOTICE } from '../phase10/harness.js';

/**
 * Phase 30, Stage 4 (ADR 0139, owner decision 1, corrections A3 and A4): face-verified
 * accounts in Discover.
 * - A verified student sees no face account until the one-time notice was shown (with the
 *   switch); "Only show verified students" is off by default and works both ways.
 * - A claimed college never satisfies "only my college", is never a reason ("same college",
 *   "same campus") and is never shown: the card says "Face verified", with no college chip.
 * - The read check drops a face account from a deck built before the setting changed.
 */
describe('Face accounts in Discover (Phase 30)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;
  /** @type {ReturnType<typeof createCandidateSource>} */
  let source;
  /** @type {any} */
  let face;
  /** @type {any} */
  let a;
  /** @type {any} */
  let c;

  beforeAll(async () => {
    b = await startBackend({ ...FACE_NOTICE, APP_MIN_SUPPORTED_VERSION: '1.1.0' });
    source = createCandidateSource({ db: b.app.platform.db });
    // The face account: a complete profile whose account is then made face-verified (the face
    // flow itself is covered in face.integration.test.js). Made first, so the students' decks
    // are built with its card as a face account.
    face = await b.signUp();
    await b.completeProfile(face, { name: 'Faiza' });
    // A real face account has a face template, and its main photo must be that face (ADR 0140),
    // otherwise the photo job hides it (`face_photo`). Index the main photo as this account's
    // template before marking it face-verified, then let the photo check record the match, so
    // a photo job that runs late cannot hide the account and race the assertions below.
    const [main] = await b.infra.admin`SELECT id, key_1080 FROM profiles.photos
      WHERE user_id = ${face.id} AND status = 'approved' ORDER BY position LIMIT 1`;
    const bytes = await b.storage.read(main.key_1080, 10 * 1024 * 1024);
    const { faceId } = await b.face.indexFace(bytes, face.id);
    await b.infra.admin`INSERT INTO safety.face_templates (face_id, user_id, created_at)
      VALUES (${faceId}, ${face.id}, now())`;
    await b.infra
      .admin`UPDATE identity.users SET verification_method = 'face' WHERE id = ${face.id}`;
    const photoJob = /** @type {any} */ (b.app).boot.jobs.find(
      (/** @type {any} */ j) => j.name === 'profiles.photoVisibility',
    );
    await photoJob.handler({ data: { userId: face.id } });
    await eventually(async () => {
      const [row] = await b.infra.admin`SELECT p.status, ph.face_match FROM profiles.profiles p
        JOIN profiles.photos ph ON ph.id = ${main.id} WHERE p.user_id = ${face.id}`;
      return row?.status === 'active' && row.face_match === 'match' ? row : null;
    }, WAIT_MS);
    a = await b.signUp();
    c = await b.signUp();
    for (const user of [a, c]) await b.completeProfile(user);
    for (const user of [face, a, c]) {
      await eventually(() => source.viewer(user.id, new Date()), WAIT_MS);
    }
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  const today = () => new Date();
  /** @param {any} user */
  const candidateIds = async (user) => {
    const viewer = /** @type {any} */ (await source.viewer(user.id, today()));
    return (await source.candidates(viewer, today(), 100)).map((x) => x.userId);
  };
  /** @param {any} user @param {Record<string, unknown>} body */
  const put = (user, body) =>
    b.call('PUT', '/v1/me/discovery-settings', { token: user.token, body });
  /** @param {any} user */
  const settings = async (user) =>
    (await b.call('GET', '/v1/me/discovery-settings', { token: user.token })).body;

  it('before the notice a student sees no face account; the notice is due and the setting is off', async () => {
    expect(await settings(a)).toMatchObject({ verifiedStudentsOnly: false, faceNoticeDue: true });
    expect(await candidateIds(a)).toContain(c.id);
    expect(await candidateIds(a)).not.toContain(face.id);
    // The face account itself is never asked (it is not a verified student).
    expect(await settings(face)).toMatchObject({ faceNoticeDue: false });
    // It sees the students (their setting is off).
    expect(await candidateIds(face)).toEqual(expect.arrayContaining([a.id, c.id]));
  });

  it('after the notice the face account appears, labelled "Face verified" with no college or campus', async () => {
    const seen = await put(a, { faceNoticeSeen: true });
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ faceNoticeDue: false, verifiedStudentsOnly: false });
    expect(await candidateIds(a)).toContain(face.id);
    const card = await eventually(async () => {
      const deck = await b.call('GET', '/v1/deck', { token: a.token });
      return deck.body.cards?.find((/** @type {any} */ x) => x.userId === face.publicId) ?? null;
    }, WAIT_MS);
    expect(card).toMatchObject({ verification: 'face', collegeName: 'Face verified' });
    expect(card.collegeShortName).toBeUndefined();
    for (const why of card.why ?? []) {
      expect(['same_college', 'same_campus']).not.toContain(why.kind);
    }
  });

  it('"Only show verified students" works both ways and a built deck drops the face account at once', async () => {
    const on = await put(a, { verifiedStudentsOnly: true });
    expect(on.body.verifiedStudentsOnly).toBe(true);
    expect(await candidateIds(a)).not.toContain(face.id);
    const check = await source.readCheck(a.id, [face.id, c.id], today());
    expect([...check.allowed.keys()]).toEqual([c.id]);
    // The other way: a student with the setting on is not shown to the face account.
    expect(await candidateIds(face)).not.toContain(a.id);
    expect(await candidateIds(face)).toContain(c.id);
    await put(a, { verifiedStudentsOnly: false });
    expect(await candidateIds(a)).toContain(face.id);
    expect(await candidateIds(face)).toContain(a.id);
  });

  it('a claimed college never counts as "my college", on either side', async () => {
    const denied = await put(face, { collegeFilter: 'my_college' });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toMatchObject({
      code: 'STUDENT_VERIFICATION_REQUIRED',
      details: { action: 'upload_student_id' },
    });
    expect((await put(face, { collegeVisibility: 'my_college' })).status).toBe(403);
    // A student who sees only their own college does not see a face account that claims it.
    await put(c, { faceNoticeSeen: true });
    expect(await candidateIds(c)).toContain(face.id);
    await put(c, { collegeFilter: 'my_college' });
    expect(await candidateIds(c)).toContain(a.id);
    expect(await candidateIds(c)).not.toContain(face.id);
    // Nor does one visible to their own college only appear to it.
    await put(c, { collegeFilter: 'all_colleges' });
    await put(c, { collegeVisibility: 'my_college' });
    expect(await candidateIds(face)).not.toContain(c.id);
    const viewer = /** @type {any} */ (await source.viewer(face.id, today()));
    const hidden = await /** @type {NonNullable<typeof source.otherCollegeOnlyAmong>} */ (
      source.otherCollegeOnlyAmong
    )(viewer, [c.id, a.id]);
    expect([...hidden]).toEqual([c.id]);
    await put(c, { collegeVisibility: 'all_colleges' });
  });

  it('the settings changes are versioned (decks built before are discarded)', async () => {
    const before = (await settings(a)).version;
    const changed = await put(a, { verifiedStudentsOnly: true });
    expect(changed.body.version).toBeGreaterThan(before);
    const again = await put(a, { verifiedStudentsOnly: true });
    expect(again.body.version).toBe(changed.body.version);
    await put(a, { verifiedStudentsOnly: false });
  });
});
