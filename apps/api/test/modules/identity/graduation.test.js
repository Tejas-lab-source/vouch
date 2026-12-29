// @ts-check
import { describe, expect, it } from 'vitest';
import { buildIdentityHandlers } from '../../../src/modules/identity/adapters/wiring.js';
import { makeGraduation } from '../../../src/modules/identity/application/graduation.js';
import {
  acceptableGradYear,
  graduationDueAt,
  graduationOf,
} from '../../../src/modules/identity/domain/graduation.js';
import { CTX, fakeDeps, SIGNUP } from './fakes.js';

const RULES = { date: '07-01', reminderDays: 30 };
const EMAIL = 'aditi@northfield.example.edu';

describe('graduation rules (ADR 0038)', () => {
  it('graduation ends at 00:00 IST on the configured date', () => {
    expect(graduationDueAt(2027, '07-01').toISOString()).toBe('2027-06-30T18:30:00.000Z');
  });

  it.each([
    ['2027-05-01T00:00:00Z', 'ok'],
    ['2027-06-01T00:00:00Z', 'due_soon'],
    ['2027-06-30T18:29:59Z', 'due_soon'],
    ['2027-06-30T18:30:00Z', 'lapsed'],
  ])('at %s a 2027 graduate is %s', (at, status) => {
    expect(
      graduationOf({ verificationMethod: 'college_email', gradYear: 2027 }, new Date(at), RULES),
    ).toMatchObject({ status });
  });

  it('asks for a year when there is none, and never applies to ID-verified accounts', () => {
    const now = new Date('2027-01-01T00:00:00Z');
    expect(
      graduationOf({ verificationMethod: 'college_email', gradYear: null }, now, RULES).status,
    ).toBe('needs_grad_year');
    expect(graduationOf({ verificationMethod: 'id_card', gradYear: 2020 }, now, RULES).status).toBe(
      'not_applicable',
    );
    // Phase 30 (D6): a face account whose student ID was approved lapses like a college email;
    // a face account that is not a verified student yet does not.
    expect(
      graduationOf(
        { verificationMethod: 'id_card', gradYear: 2020, faceUpgradedAt: new Date(0) },
        now,
        RULES,
      ).status,
    ).toBe('lapsed');
    expect(graduationOf({ verificationMethod: 'face', gradYear: 2020 }, now, RULES).status).toBe(
      'not_applicable',
    );
  });

  it('a year is acceptable only while its end is ahead', () => {
    const now = new Date('2027-07-02T00:00:00Z');
    expect(acceptableGradYear(2027, now, RULES)).toBe(false);
    expect(acceptableGradYear(2028, now, RULES)).toBe(true);
  });
});

describe('graduation use cases', () => {
  /** Signs up a college-email user; returns the handlers and the actor. */
  async function signedUp(/** @type {any} */ signup = SIGNUP) {
    const { deps, state, advance } = fakeDeps({ codes: ['111111', '222222', '333333'] });
    const h = buildIdentityHandlers(deps);
    await h.requestOtp({ email: EMAIL, turnstileToken: 'ok' }, CTX);
    await h.verifyOtp({ email: EMAIL, code: '111111', device: { platform: 'ios' }, signup }, CTX);
    const user = [...state.users.values()][0];
    const session = [...state.sessions.values()].at(-1);
    const actor = /** @type {any} */ ({ type: 'user', userId: user?.id, sessionId: session?.id });
    return { deps, state, advance, h, user, ctx: { ...CTX, actor } };
  }

  it('a new college-email account must give a graduation year that is still ahead', async () => {
    const { deps } = fakeDeps();
    const h = buildIdentityHandlers(deps);
    await h.requestOtp({ email: EMAIL, turnstileToken: 'ok' }, CTX);
    const { gradYear: _omitted, ...withoutYear } = SIGNUP;
    await expect(
      h.verifyOtp(
        { email: EMAIL, code: '123456', device: { platform: 'ios' }, signup: withoutYear },
        CTX,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'Add your graduation year.' });
    await expect(
      h.verifyOtp(
        {
          email: EMAIL,
          code: '123456',
          device: { platform: 'ios' },
          signup: { ...SIGNUP, gradYear: 2025 },
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('an older account without a year sets it once', async () => {
    const { h, state, user, ctx } = await signedUp();
    user.gradYear = null;
    expect(await h.setGradYear({ gradYear: 2029 }, ctx)).toEqual({ gradYear: 2029, status: 'ok' });
    await expect(h.setGradYear({ gradYear: 2030 }, ctx)).rejects.toMatchObject({
      code: 'GRAD_YEAR_ALREADY_SET',
    });
    expect(state.events.at(-1)).toMatchObject({
      name: 'user.graduation_changed.v1',
      payload: { status: 'ok', gradYear: 2029 },
    });
  });

  it('the daily job moves accounts to due_soon, then lapsed, once each', async () => {
    const { deps, state, advance } = await signedUp({ ...SIGNUP, gradYear: 2027 });
    const job = makeGraduation(deps);
    expect(await job.tick()).toBe(0); // 2026-11-21: far from July 2027
    advance(Date.parse('2027-06-10T00:00:00Z') - deps.clock.now().getTime());
    expect(await job.tick()).toBe(1);
    expect(await job.tick()).toBe(0);
    advance(Date.parse('2027-07-02T00:00:00Z') - deps.clock.now().getTime());
    expect(await job.tick()).toBe(1);
    const changes = state.events.filter((e) => e.name === 'user.graduation_changed.v1');
    expect(changes.map((e) => e.payload.status)).toEqual(['due_soon', 'lapsed']);
  });

  it('re-verification needs a code sent to the same college, then restores the account', async () => {
    const { h, deps, state, advance, user, ctx } = await signedUp({ ...SIGNUP, gradYear: 2027 });
    advance(Date.parse('2027-07-02T00:00:00Z') - deps.clock.now().getTime());
    await makeGraduation(deps).tick();
    expect(user.graduationStatus).toBe('lapsed');

    await expect(
      h.requestReverifyOtp({ email: 'aditi@other.example.edu' }, ctx),
    ).rejects.toMatchObject({ code: 'EMAIL_DOMAIN_NOT_ALLOWED' });
    expect(await h.requestReverifyOtp({ email: 'a.k@northfield.example.edu' }, ctx)).toEqual({
      sent: true,
    });
    const code = String(state.sent.at(-1)?.code);
    await expect(
      h.reverify({ email: 'a.k@northfield.example.edu', code: '000000', gradYear: 2029 }, ctx),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(
      h.reverify({ email: 'a.k@northfield.example.edu', code, gradYear: 2027 }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(
      await h.reverify({ email: 'a.k@northfield.example.edu', code, gradYear: 2029 }, ctx),
    ).toEqual({ gradYear: 2029, status: 'ok' });
    expect(user).toMatchObject({ gradYear: 2029, graduationStatus: 'ok' });
    // A sign-in code for the same address is a different key: it cannot re-verify.
    await expect(
      h.reverify({ email: 'a.k@northfield.example.edu', code, gradYear: 2029 }, ctx),
    ).rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('the profile sees the graduation state', async () => {
    const { deps, advance, user } = await signedUp({ ...SIGNUP, gradYear: 2027 });
    const g = makeGraduation(deps);
    expect(await g.graduationFor(String(user.id))).toMatchObject({ status: 'ok', gradYear: 2027 });
    advance(Date.parse('2027-06-10T00:00:00Z') - deps.clock.now().getTime());
    expect(await g.graduationFor(String(user.id))).toMatchObject({
      status: 'due_soon',
      dueAt: '2027-06-30T18:30:00.000Z',
    });
  });
});
