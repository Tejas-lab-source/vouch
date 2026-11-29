// @ts-check
import { describe, expect, it, vi } from 'vitest';
import {
  nextVerificationStep,
  openFaceCheckOnWeb,
  runNativeFaceCheck,
} from '../src/verification/index.js';

const started = {
  faceCheckId: 'fc1',
  sessionId: 's1',
  provider: /** @type {const} */ ('rekognition'),
  credentials: { region: 'ap-south-1', accessKeyId: 'a', secretAccessKey: 'b', sessionToken: 'c' },
};

describe('Path 2 steps (Phase 15A)', () => {
  it('follow the server status in order', () => {
    const base = { phoneVerified: false, referencePhoto: false, faceCheck: 'none', idCard: 'none' };
    expect(nextVerificationStep(undefined)).toBe('loading');
    expect(nextVerificationStep(base)).toBe('phone');
    expect(nextVerificationStep({ ...base, phoneVerified: true })).toBe('reference');
    expect(nextVerificationStep({ ...base, phoneVerified: true, referencePhoto: true })).toBe(
      'face',
    );
    expect(
      nextVerificationStep({
        ...base,
        phoneVerified: true,
        referencePhoto: true,
        faceCheck: 'passed',
      }),
    ).toBe('id');
    expect(nextVerificationStep({ ...base, idCard: 'pending' })).toBe('waiting');
    expect(nextVerificationStep({ ...base, idCard: 'approved' })).toBe('done');
  });
});

describe('the native face check never blocks sign-up (web fallback)', () => {
  it('no native module (Expo Go, web export, an older build): fallback without starting a check', async () => {
    const start = vi.fn();
    expect(await runNativeFaceCheck({ start, finish: vi.fn(), nativeModule: null })).toEqual({
      kind: 'fallback',
      reason: 'missing',
    });
    expect(start).not.toHaveBeenCalled();
  });

  it('the native module throws: fallback, and the server result is never claimed', async () => {
    const finish = vi.fn();
    const nativeModule = { start: vi.fn(async () => Promise.reject(new Error('camera'))) };
    expect(await runNativeFaceCheck({ start: async () => started, finish, nativeModule })).toEqual({
      kind: 'fallback',
      reason: 'error',
    });
    expect(finish).not.toHaveBeenCalled();
  });

  it('a finished native check asks the server for the result, with the short-lived credentials', async () => {
    const nativeModule = { start: vi.fn(async () => ({ status: /** @type {const} */ ('done') })) };
    const finish = vi.fn(async () => ({
      status: /** @type {const} */ ('passed'),
      attemptsLeftToday: 2,
    }));
    expect(await runNativeFaceCheck({ start: async () => started, finish, nativeModule })).toEqual({
      kind: 'passed',
    });
    expect(nativeModule.start).toHaveBeenCalledWith({ sessionId: 's1', ...started.credentials });
    expect(finish).toHaveBeenCalledWith({ id: 'fc1' });
  });

  it('a cancelled check is neither passed nor failed', async () => {
    const nativeModule = { start: async () => ({ status: /** @type {const} */ ('cancelled') }) };
    expect(
      await runNativeFaceCheck({ start: async () => started, finish: vi.fn(), nativeModule }),
    ).toEqual({ kind: 'cancelled' });
  });

  it('"Finish on the web" opens the single-use link from the server', async () => {
    const openUrl = vi.fn(async () => true);
    const url = 'https://app.example.com/verify/face#token=abc';
    expect(await openFaceCheckOnWeb({ webLink: async () => ({ url }), openUrl })).toBe(url);
    expect(openUrl).toHaveBeenCalledWith(url);
  });
});
