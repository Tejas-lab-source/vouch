// @ts-check
import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from './react.jsx';

/**
 * Phase 33 (stage 1): sign-up progress survives closing the page. Only what the person typed
 * that is not secret: never the email code, tokens, the invite code or the consent ticks (consent
 * is always given again, on purpose). Kept for an hour at most and cleared after sign-up.
 * @typedef {{ step: 'signedOut' | 'codeSent', email: string, idCard: boolean, firstName: string, birthDate: string, gradYear: number | null }} SignupDraft
 */

export const SIGNUP_DRAFT_KEY = 'vouch.signupDraft';
export const SIGNUP_DRAFT_MAX_AGE_MS = 60 * 60 * 1000;

/** @type {SignupDraft} */
const EMPTY = {
  step: 'signedOut',
  email: '',
  idCard: false,
  firstName: '',
  birthDate: '',
  gradYear: null,
};

/**
 * Reads a saved draft, or null when there is none, it is too old or it cannot be read.
 * @param {import('./onboarding/index.js').Prefs} prefs @param {number} [now]
 * @returns {Promise<SignupDraft | null>}
 */
export async function loadSignupDraft(prefs, now = Date.now()) {
  try {
    const raw = await prefs.get(SIGNUP_DRAFT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (typeof value?.savedAt !== 'number' || now - value.savedAt > SIGNUP_DRAFT_MAX_AGE_MS) {
      return null;
    }
    return {
      step: value.step === 'codeSent' ? 'codeSent' : 'signedOut',
      email: typeof value.email === 'string' ? value.email.slice(0, 254) : '',
      idCard: value.idCard === true,
      firstName: typeof value.firstName === 'string' ? value.firstName.slice(0, 50) : '',
      birthDate: typeof value.birthDate === 'string' ? value.birthDate.slice(0, 10) : '',
      gradYear: Number.isInteger(value.gradYear) ? value.gradYear : null,
    };
  } catch {
    return null;
  }
}

/**
 * Saves the draft. Only the listed fields are written, so a caller cannot store a code by
 * mistake.
 * @param {import('./onboarding/index.js').Prefs} prefs @param {SignupDraft} draft
 * @param {number} [now]
 */
export async function saveSignupDraft(prefs, draft, now = Date.now()) {
  const { step, email, idCard, firstName, birthDate, gradYear } = { ...EMPTY, ...draft };
  try {
    await prefs.set(
      SIGNUP_DRAFT_KEY,
      JSON.stringify({ step, email, idCard, firstName, birthDate, gradYear, savedAt: now }),
    );
  } catch {
    // Storage full or blocked: the form still works, it just is not kept.
  }
}

/** @param {import('./onboarding/index.js').Prefs} prefs */
export async function clearSignupDraft(prefs) {
  try {
    await prefs.set(SIGNUP_DRAFT_KEY, '');
  } catch {
    // Nothing to clear.
  }
}

/**
 * The saved draft for the sign-in form: `draft` is null until it has been read (then the saved
 * draft, or an empty one). `save` merges changes; `clear` forgets it.
 */
export function useSignupDraft() {
  const { prefs } = /** @type {{ prefs?: import('./onboarding/index.js').Prefs }} */ (
    useServices()
  );
  const [draft, setDraft] = useState(/** @type {SignupDraft | null} */ (null));
  const current = useRef(EMPTY);
  useEffect(() => {
    let live = true;
    if (!prefs) {
      setDraft(EMPTY);
      return undefined;
    }
    void loadSignupDraft(prefs).then((saved) => {
      if (!live) return;
      current.current = saved ?? EMPTY;
      setDraft(current.current);
    });
    return () => {
      live = false;
    };
  }, [prefs]);
  const save = useCallback(
    (/** @type {Partial<SignupDraft>} */ change) => {
      current.current = { ...current.current, ...change };
      if (prefs) void saveSignupDraft(prefs, current.current);
    },
    [prefs],
  );
  const clear = useCallback(() => {
    current.current = EMPTY;
    if (prefs) void clearSignupDraft(prefs);
  }, [prefs]);
  return { draft, save, clear };
}
