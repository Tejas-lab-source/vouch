// @ts-check
import { useFaceCheckLink } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { useState } from 'react';
import { FaceCheck } from '../../features/face-check/FaceCheck.jsx';

/**
 * "Finish your face check on the web" (Phase 15A): opened from the app's single-use link when
 * the native check cannot run. No sign-in here: the 15-minute token in the URL fragment is
 * bound to one account and one attempt.
 */
export function FaceLinkPage() {
  const [token] = useState(
    () => new URLSearchParams(globalThis.location.hash.slice(1)).get('token') ?? '',
  );
  const link = useFaceCheckLink(token);
  const [passed, setPassed] = useState(false);
  return (
    <main className="w-page w-auth">
      <section className="w-auth__card" aria-labelledby="face-link-title">
        <h1 id="face-link-title" className="w-title">
          {t('verify.face.title')}
        </h1>
        {!token ? <p role="alert">{t('security.notMe.invalid')}</p> : null}
        {token && passed ? <p role="status">{t('verify.face.linkDone')}</p> : null}
        {token && !passed ? (
          <FaceCheck
            start={() => link.start.mutateAsync()}
            finish={(input) => link.finish.mutateAsync(input)}
            onPassed={() => {
              globalThis.history.replaceState(null, '', globalThis.location.pathname);
              setPassed(true);
            }}
          />
        ) : null}
      </section>
    </main>
  );
}
