// @ts-check
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOOK_TIMEOUT_MS, eventually } from '../../platform/helpers.js';
import { COLLEGE_ID, startBackend, WAIT_MS } from '../phase10/harness.js';

/**
 * Phase 15A, Stage 5 (ADRs 0032, 0036, 0037) on the real stack: lawful requests with a second
 * admin's approval, legal holds that defer erasure, biometric withdrawal, and the public
 * grievance and takedown form.
 */
describe('legal (Phase 15A, Stage 5)', () => {
  /** @type {Awaited<ReturnType<typeof startBackend>>} */
  let b;

  beforeAll(async () => {
    b = await startBackend();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await b?.stop();
  }, HOOK_TIMEOUT_MS);

  /** @param {string} userId */
  const userRow = async (userId) =>
    (
      await b.infra
        .admin`SELECT status, erasure_deferred_at FROM identity.users WHERE id = ${userId}`
    )[0];

  const body = (/** @type {string} */ publicId) => ({
    userId: publicId,
    authority: 'Cyber Crime Cell, Pune',
    reference: 'FIR 123/2026',
    legalBasis: 'BNSS section 94 notice',
    scope: ['account', 'contact', 'profile', 'activity', 'moderation'],
  });

  it('lawful requests: refused with one admin; the requester cannot approve; a second admin approves a watermarked package that expires; holds defer erasure', async () => {
    const first = await (await b.createStaff('admin')).login();
    const user = await b.signUp();
    await b.completeProfile(user);

    // One admin only: refused, with the manual runbook in the message.
    const alone = await b.call('POST', '/v1/admin/lawful-requests', {
      token: first,
      body: body(user.publicId),
    });
    expect(alone.status).toBe(409);
    expect(alone.body.error.code).toBe('LAWFUL_APPROVERS_UNAVAILABLE');
    expect(alone.body.error.message).toContain('runbook');

    const second = await (await b.createStaff('admin')).login();
    const moderator = await (await b.createStaff('moderator')).login();
    const created = await b.call('POST', '/v1/admin/lawful-requests', {
      token: first,
      body: body(user.publicId),
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'pending', holdActive: true, approvalsNeeded: 1 });
    const id = created.body.requestId;

    // Moderators cannot see or act; the requester cannot decide.
    const asModerator = await b.call('GET', '/v1/admin/lawful-requests', { token: moderator });
    expect(asModerator.status).toBe(403);
    const self = await b.call('POST', `/v1/admin/lawful-requests/${id}/decision`, {
      token: first,
      body: { decision: 'approve', note: 'mine' },
    });
    expect(self.status).toBe(403);
    const notYet = await b.call('GET', `/v1/admin/lawful-requests/${id}/package`, {
      token: first,
    });
    expect(notYet.status).toBe(404);

    const approved = await b.call('POST', `/v1/admin/lawful-requests/${id}/decision`, {
      token: second,
      body: { decision: 'approve', note: 'Order checked with the lawyer.' },
    });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.disclosure.watermark).toContain(`Vouch lawful disclosure ${id}`);
    const twice = await b.call('POST', `/v1/admin/lawful-requests/${id}/decision`, {
      token: second,
      body: { decision: 'approve', note: 'again' },
    });
    expect(twice.status).toBe(409);

    const pkg = await b.call('GET', `/v1/admin/lawful-requests/${id}/package`, { token: first });
    expect(pkg.status).toBe(200);
    expect(pkg.body.package.watermark).toBe(pkg.body.watermark);
    expect(pkg.body.package.contact.watermark).toBe(pkg.body.watermark);
    expect(pkg.body.package.contact.data.email).toBe(user.email.toLowerCase());
    expect(pkg.body.package.profile.data).toBeTruthy();
    expect(pkg.body.package.activity.data.data.identity).toBeTruthy();
    // Phase 16 (ADR 0056): the interaction log reaches a lawful request as counts, never rows.
    expect(pkg.body.package.activity.data.data.discovery).toEqual({ counts: expect.any(Object) });
    const logged = await b.infra.admin`SELECT purpose, actor_type FROM platform.pii_access_log
      WHERE subject_id = ${user.id} AND purpose = 'lawful_request'`;
    expect(logged.length).toBeGreaterThan(0);
    await eventually(async () => {
      const actions = (await b.auditRows()).map((r) => r.action);
      return ['lawful.requested', 'lawful.approved', 'lawful.disclosed', 'lawful.downloaded'].every(
        (a) => actions.includes(a),
      )
        ? actions
        : null;
    }, WAIT_MS);

    // The user deletes the account while held: signed out and hidden now, not erased.
    const deleted = await b.call('DELETE', '/v1/me', { token: user.token });
    expect(deleted.status).toBe(202);
    expect((await userRow(user.id)).erasure_deferred_at).not.toBeNull();
    await eventually(async () => {
      const [p] = await b.infra
        .admin`SELECT hidden_reasons FROM profiles.profiles WHERE user_id = ${user.id}`;
      return p?.hidden_reasons?.includes('account_deleted') ? p : null;
    }, WAIT_MS);
    const [kept] = await b.infra
      .admin`SELECT email_enc FROM identity.retained_contacts WHERE user_id = ${user.id}`;
    expect(kept.email_enc).toBeTruthy();

    // The package expires (24 h): gone from the API and purged; the disclosure record stays.
    await b.infra.admin`UPDATE admin.lawful_packages SET expires_at = now() - interval '1 second'`;
    const expired = await b.call('GET', `/v1/admin/lawful-requests/${id}/package`, {
      token: first,
    });
    expect(expired.status).toBe(404);
    await b.app.platform.jobs.add('admin.retentionTick', {});
    await eventually(
      async () => (await b.infra.admin`SELECT 1 FROM admin.lawful_packages`).length === 0 || null,
      WAIT_MS,
    );
    expect(
      await b.infra.admin`SELECT 1 FROM admin.lawful_disclosures WHERE request_id = ${id}`,
    ).toHaveLength(1);

    // Closing releases the hold: the deferred erasure starts.
    const closed = await b.call('POST', `/v1/admin/lawful-requests/${id}/close`, {
      token: second,
      body: { note: 'Disclosed and acknowledged.' },
    });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ status: 'closed', holdActive: false });
    await eventually(async () => {
      const rows = await b.infra.admin`SELECT 1 FROM profiles.profiles WHERE user_id = ${user.id}`;
      return rows.length === 0 || null;
    }, WAIT_MS);
    expect((await userRow(user.id)).erasure_deferred_at).toBeNull();
  });

  it('a rejection releases the hold at once', async () => {
    const a = await (await b.createStaff('admin')).login();
    const c = await (await b.createStaff('admin')).login();
    const user = await b.signUp();
    const created = await b.call('POST', '/v1/admin/lawful-requests', {
      token: a,
      body: body(user.publicId),
    });
    const rejected = await b.call(
      'POST',
      `/v1/admin/lawful-requests/${created.body.requestId}/decision`,
      { token: c, body: { decision: 'reject', note: 'No valid order.' } },
    );
    expect(rejected.body).toMatchObject({ status: 'rejected', holdActive: false });
    expect(
      await b.infra
        .admin`SELECT 1 FROM identity.legal_holds WHERE user_id = ${user.id} AND released_at IS NULL`,
    ).toHaveLength(0);
  });

  it('withdrawing the biometric consent deletes the face data and sends a student-ID account back to review', async () => {
    const user = await b.signUp({
      email: `p2-withdraw-${Date.now()}@personal.example.com`,
      verification: 'id_card',
      collegeId: COLLEGE_ID,
    });
    // As if the review had been approved: active, with a face template kept.
    await b.infra.admin`UPDATE identity.users SET status = 'active' WHERE id = ${user.id}`;
    await b.infra
      .admin`INSERT INTO safety.face_templates (face_id, user_id) VALUES ('face-w-1', ${user.id})`;
    const res = await b.call('DELETE', '/v1/me/consents/biometric', { token: user.token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ biometricConsent: false, reverify: true });
    expect((await userRow(user.id)).status).toBe('pending_review');
    const consents = await b.infra.admin`SELECT purposes, withdrawn_at FROM identity.consents
      WHERE user_id = ${user.id} ORDER BY granted_at, withdrawn_at NULLS LAST`;
    expect(consents.some((c) => c.purposes.includes('biometric') && c.withdrawn_at)).toBe(true);
    expect(
      consents.some(
        (c) =>
          !c.withdrawn_at && c.purposes.includes('matching') && !c.purposes.includes('biometric'),
      ),
    ).toBe(true);
    await eventually(
      async () =>
        (await b.infra.admin`SELECT 1 FROM safety.face_templates WHERE user_id = ${user.id}`)
          .length === 0 || null,
      WAIT_MS,
    );
    // Signed out everywhere: the old session no longer works.
    const after = await b.call('GET', '/v1/me/devices', { token: user.token });
    expect(after.status).toBe(401);
  });

  it('the public grievance form: acknowledged by email at once; an intimate-image complaint naming a profile disables it; the officer resolves it', async () => {
    const admin = await (await b.createStaff('admin')).login();
    const target = await b.signUp();
    await b.completeProfile(target);
    const sent = await b.call('POST', '/v1/public/grievances', {
      body: {
        kind: 'intimate_image',
        email: 'Victim@Example.com',
        target: `https://vouch.example/u/${target.publicId}`,
        description: 'Someone posted my photos without consent.',
        turnstileToken: 'dev',
      },
    });
    expect(sent.status).toBe(201);
    expect(sent.body.reference).toMatch(/^G-[A-Z0-9]{8}$/);
    expect(sent.body.acknowledged).toBe(true);
    const ack = b.notices.find((n) => n.text.includes(sent.body.reference));
    expect(ack?.to).toBe('victim@example.com');
    const [row] = await b.infra
      .admin`SELECT id, report_id, contact_email_enc, resolve_due_at, created_at
      FROM safety.grievances WHERE reference = ${sent.body.reference}`;
    expect(row.contact_email_enc.toString()).not.toContain('victim');
    expect(row.resolve_due_at.getTime() - row.created_at.getTime()).toBe(2 * 3600_000);
    const [report] = await b.infra.admin`SELECT via, priority, content_disabled_at
      FROM safety.reports WHERE id = ${row.report_id}`;
    expect(report).toMatchObject({ via: 'public_form', priority: 'ncii' });
    expect(report.content_disabled_at).not.toBeNull();

    const queue = await b.call('GET', '/v1/admin/grievances', { token: admin });
    const listed = queue.body.items.find((/** @type {any} */ g) => g.grievanceId === row.id);
    expect(listed).toMatchObject({ kind: 'intimate_image', targetUserId: target.publicId });
    const resolved = await b.call('POST', `/v1/admin/grievances/${row.id}/resolution`, {
      token: admin,
      body: { outcome: 'resolved', note: 'The photos were removed and the account banned.' },
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('resolved');
    await eventually(
      () =>
        b.notices.find(
          (n) => n.to === 'victim@example.com' && n.text.includes('The photos were removed'),
        ) ?? null,
      WAIT_MS,
    );
    const logged = await b.infra.admin`SELECT 1 FROM platform.pii_access_log
      WHERE subject_id = ${row.id} AND purpose = 'grievance'`;
    expect(logged.length).toBe(1);
  });

  it('a takedown order has a 3-hour deadline; one address may file five complaints a day', async () => {
    const one = (/** @type {number} */ i) =>
      b.call('POST', '/v1/public/grievances', {
        body: {
          kind: i === 0 ? 'takedown_order' : 'other',
          email: 'officer@police.example.gov.in',
          description: `Order number ${i}: please act on the named account.`,
          orderReference: `Order ${i}/2026`,
          turnstileToken: 'dev',
        },
      });
    const first = await one(0);
    const [row] = await b.infra.admin`SELECT resolve_due_at, created_at FROM safety.grievances
      WHERE reference = ${first.body.reference}`;
    expect(row.resolve_due_at.getTime() - row.created_at.getTime()).toBe(3 * 3600_000);
    for (let i = 1; i < 5; i += 1) expect((await one(i)).status).toBe(201);
    expect((await one(5)).status).toBe(429);
  });
});
