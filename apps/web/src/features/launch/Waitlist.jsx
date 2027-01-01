// @ts-check
import { errorKey, useServices } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Phase 33, Stage 6 (`launch.waitlist.v1`): after a college email is refused, leave that same
 * email for when the college opens. Tap only: the email is already typed. Consent is needed;
 * other news is a separate, unticked box. The removal code is shown once and kept on this device.
 * @param {{ email: string }} props
 */
export function WaitlistPanel({ email }) {
  const { auth } = useServices();
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(/** @type {string | null} */ (null));
  const [left, setLeft] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));

  if (left) return <p className="w-notice">{t('simple.waitlist.left')}</p>;
  if (code) {
    return (
      <section className="w-waitlist" aria-live="polite">
        <p>{t('simple.waitlist.done')}</p>
        <p className="w-muted">{t('simple.waitlist.code', { code })}</p>
        <Button
          variant="ghost"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await auth.leaveWaitlist(email, code);
              setLeft(true);
            } catch (e) {
              setError(t(errorKey(e, 'email')));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('simple.waitlist.leave')}
        </Button>
        {error ? <p role="alert">{error}</p> : null}
      </section>
    );
  }
  return (
    <section className="w-waitlist" aria-label={t('simple.waitlist.title')}>
      <h3 className="w-subtitle">{t('simple.waitlist.title')}</h3>
      <p className="w-muted">{t('simple.waitlist.body')}</p>
      <label className="w-check">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        <span>{t('simple.waitlist.consent')}</span>
      </label>
      <label className="w-check">
        <input
          type="checkbox"
          checked={marketing}
          onChange={(event) => setMarketing(event.target.checked)}
        />
        <span>{t('simple.waitlist.marketing')}</span>
      </label>
      <Button
        block
        disabled={!consent}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            setCode(await auth.joinWaitlist(email, { marketing }));
          } catch (e) {
            setError(t(errorKey(e, 'email')));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t('simple.waitlist.join')}
      </Button>
      {error ? (
        <p className="v-field__error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
