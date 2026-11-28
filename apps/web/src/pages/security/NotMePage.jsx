// @ts-check
import { securityNotMe } from '@vouch/api-client';
import { errorKey, useServices } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Icon, ShieldCheck } from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';

/**
 * "This wasn't me" from a login-alert email (Phase 15A, ADR 0031). The single-use token is in
 * the URL fragment (`#token=…`), so it never reaches a server log; the page posts it only when
 * the person confirms, then signs this browser out too.
 */
export function NotMePage() {
  const { client, session } = useServices();
  const [token] = useState(() =>
    new URLSearchParams(globalThis.location.hash.slice(1)).get('token'),
  );
  const [state, setState] = useState(/** @type {'ready' | 'busy' | 'done' | 'error'} */ ('ready'));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const confirm = async () => {
    if (!token) return;
    setState('busy');
    try {
      await securityNotMe(client, { body: { token } });
      globalThis.history.replaceState(null, '', globalThis.location.pathname);
      await session.end('security');
      setState('done');
    } catch (e) {
      setError(t(errorKey(e)));
      setState('error');
    }
  };

  return (
    <main className="w-page w-auth">
      <section className="w-auth__card" aria-labelledby="not-me-title">
        <span className="w-step-icon" aria-hidden="true">
          <Icon icon={ShieldCheck} />
        </span>
        <h1 id="not-me-title" className="w-title">
          {t('security.notMe.title')}
        </h1>
        {state === 'done' ? (
          <p role="status">{t('security.notMe.done')}</p>
        ) : !token || state === 'error' ? (
          <p role="alert">{error ?? t('security.notMe.invalid')}</p>
        ) : (
          <>
            <p className="w-muted">{t('security.notMe.body')}</p>
            <Button block loading={state === 'busy'} onClick={() => void confirm()}>
              {t('security.notMe.confirm')}
            </Button>
          </>
        )}
        <Link className="v-button v-button--ghost" to="/sign-in">
          {t('auth.title')}
        </Link>
      </section>
    </main>
  );
}
