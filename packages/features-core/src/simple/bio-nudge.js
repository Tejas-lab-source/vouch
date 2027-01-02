// @ts-check
import { useCallback, useEffect, useState } from 'react';
import { useMyProfile } from '../profile/index.js';
import { useFlags, useServices } from '../react.jsx';

/** Where "not now" is remembered (small, non-personal). */
export const BIO_NUDGE_KEY = 'vouch.bioNudge.dismissed';

/**
 * Phase 33 (Stage 3, `onboarding.simple.v1`): whether to show the gentle "add a bio" card. Only
 * after the first match, only while the bio is empty, never blocking, and "Not now" hides it
 * for good on this device.
 * @param {boolean} hasMatch  The person has at least one match or conversation.
 * @param {{ simple?: boolean, bio?: string | null, dismissed?: boolean }} state
 */
export function shouldNudgeBio(hasMatch, { simple = false, bio = null, dismissed = false }) {
  return simple && hasMatch && !dismissed && (bio ?? '').trim().length === 0;
}

/** @param {boolean} hasMatch */
export function useBioNudge(hasMatch) {
  const { prefs } = useServices();
  const simple = useFlags()['onboarding.simple.v1'] === true;
  const profile = useMyProfile();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => {
    let live = true;
    if (!prefs) {
      setDismissed(false);
      return undefined;
    }
    void prefs.get(BIO_NUDGE_KEY).then((value) => {
      if (live) setDismissed(value === '1');
    });
    return () => {
      live = false;
    };
  }, [prefs]);
  const dismiss = useCallback(() => {
    setDismissed(true);
    void prefs?.set(BIO_NUDGE_KEY, '1');
  }, [prefs]);
  return {
    show: shouldNudgeBio(hasMatch, { simple, bio: profile.data?.bio ?? null, dismissed }),
    dismiss,
  };
}
