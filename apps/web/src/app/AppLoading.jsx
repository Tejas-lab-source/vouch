// @ts-check
import { t } from '@vouch/i18n';
import { Wordmark } from '@vouch/ui-web';
import { useEffect, useState } from 'react';

/** After this long, say the server may be waking up (the free plan sleeps when idle). */
export const SLOW_AFTER_MS = 4000;

/**
 * The full-page loading screen shown while the session and first data load. It is visible in
 * both themes (wordmark and spinner, not a faint bar), and after a few seconds it explains the
 * wait: a sleeping server can take up to a minute to answer its first request.
 * @param {{ slowAfterMs?: number }} [props]
 */
export function AppLoading({ slowAfterMs = SLOW_AFTER_MS } = {}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), slowAfterMs);
    return () => clearTimeout(timer);
  }, [slowAfterMs]);
  return (
    <main className="w-page w-loading" aria-busy="true" aria-label={t('common.loading')}>
      <Wordmark height={36} />
      <span className="v-spinner w-loading__spinner" aria-hidden="true" />
      <p className="w-loading__text" role="status" aria-live="polite">
        {slow ? t('common.wakingUp') : t('common.loading')}
      </p>
    </main>
  );
}
