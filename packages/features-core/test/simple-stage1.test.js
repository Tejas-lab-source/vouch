// @ts-check
import { ApiError } from '@vouch/api-client';
import { describe, expect, it } from 'vitest';
import { errorKey } from '../src/auth.js';
import {
  clearSignupDraft,
  loadSignupDraft,
  saveSignupDraft,
  SIGNUP_DRAFT_KEY,
  SIGNUP_DRAFT_MAX_AGE_MS,
} from '../src/signup-draft.js';
import { memoryPrefs } from '../src/onboarding/index.js';

/** @param {string} code */
const err = (code) => new ApiError({ code, message: 'x', status: 400 });

describe('Phase 33 stage 1: error messages', () => {
  it('VALIDATION_FAILED says "valid email" only on the email steps', () => {
    expect(errorKey(err('VALIDATION_FAILED'), 'email')).toBe('auth.email.invalid');
    expect(errorKey(err('VALIDATION_FAILED'))).toBe('error.form');
    expect(errorKey(err('VALIDATION_FAILED'), 'face')).toBe('error.form');
  });

  it('gives a what-to-do message for common codes instead of the generic one', () => {
    for (const code of [
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'INTERNAL',
      'APP_VERSION_UNSUPPORTED',
      'PROFILE_INCOMPLETE',
      'PHOTO_LIMIT_REACHED',
      'NOT_MATCHED',
      'BLOCKED',
      'CONVERSATION_CLOSED',
      'MESSAGE_REJECTED',
      'PROFILE_TEXT_REJECTED',
      'FEATURE_RESTRICTED',
      'CONSENT_REQUIRED',
    ]) {
      expect(errorKey(err(code)), code).not.toBe('common.error');
    }
    expect(errorKey(err('FEATURE_DISABLED'), 'face')).toBe('auth.face.unavailable');
    expect(errorKey(err('FEATURE_DISABLED'))).toBe('error.unavailable');
    expect(errorKey(new Error('boom'))).toBe('common.error');
  });
});

describe('Phase 33 stage 1: sign-up draft', () => {
  it('keeps what was typed, never a code, and forgets it after an hour or when cleared', async () => {
    const prefs = memoryPrefs();
    const draft = /** @type {any} */ ({
      step: 'codeSent',
      email: 'a@northfield.edu',
      idCard: false,
      firstName: 'Asha',
      birthDate: '2004-05-06',
      gradYear: 2027,
      code: '123456',
      inviteCode: 'SECRET',
    });
    await saveSignupDraft(prefs, draft, 1000);
    const raw = String(await prefs.get(SIGNUP_DRAFT_KEY));
    expect(raw).not.toContain('123456');
    expect(raw).not.toContain('SECRET');
    expect(await loadSignupDraft(prefs, 2000)).toEqual({
      step: 'codeSent',
      email: 'a@northfield.edu',
      idCard: false,
      firstName: 'Asha',
      birthDate: '2004-05-06',
      gradYear: 2027,
    });
    expect(await loadSignupDraft(prefs, 1000 + SIGNUP_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    await clearSignupDraft(prefs);
    expect(await loadSignupDraft(prefs, 2000)).toBeNull();
  });

  it('ignores a broken saved value', async () => {
    const prefs = memoryPrefs();
    await prefs.set(SIGNUP_DRAFT_KEY, '{not json');
    expect(await loadSignupDraft(prefs)).toBeNull();
  });
});
