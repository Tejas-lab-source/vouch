// @ts-check
import { useGrievance } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { NOTICE_PLACEHOLDERS } from '@vouch/i18n/privacy-notice';
import { Button, Input } from '@vouch/ui-web';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { captchaToken } from '../../shared/lib/captcha.js';

const KINDS = /** @type {const} */ ([
  ['intimate_image', 'grievance.kind.intimateImage'],
  ['impersonation', 'grievance.kind.impersonation'],
  ['takedown_order', 'grievance.kind.takedownOrder'],
  ['urgent', 'grievance.kind.urgent'],
  ['privacy', 'grievance.kind.privacy'],
  ['account', 'grievance.kind.account'],
  ['other', 'grievance.kind.other'],
]);

/**
 * The public grievance and takedown form (Phase 15A, ADR 0037). No account is needed; a
 * Turnstile check protects it. The reply comes by email with a reference.
 */
export function GrievancePage() {
  const send = useGrievance();
  const [kind, setKind] = useState(/** @type {string | null} */ (null));
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [description, setDescription] = useState('');
  const [order, setOrder] = useState('');
  const legend = useId();
  const descriptionId = useId();
  const ready = kind && email.includes('@') && description.trim().length >= 10;

  if (send.isSuccess) {
    return (
      <main className="w-page w-notice">
        <h1 className="w-title">{t('grievance.title')}</h1>
        <p role="status">
          {t('grievance.sent', {
            reference: send.data.reference,
            date: new Date(send.data.resolveDueAt).toLocaleString(),
          })}
        </p>
        <Link to="/safety/help">{t('help.title')}</Link>
      </main>
    );
  }
  return (
    <main className="w-page w-notice">
      <h1 className="w-title">{t('grievance.title')}</h1>
      <p>{t('grievance.intro')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          void (async () =>
            send.mutate({
              kind: /** @type {any} */ (kind),
              email: email.trim(),
              description: description.trim(),
              turnstileToken: await captchaToken(),
              ...(name.trim() ? { name: name.trim() } : {}),
              ...(target.trim() ? { target: target.trim() } : {}),
              ...(order.trim() ? { orderReference: order.trim() } : {}),
            }))();
        }}
      >
        <fieldset className="w-fieldset" aria-labelledby={legend}>
          <legend id={legend} className="v-field__label">
            {t('grievance.kind')}
          </legend>
          {KINDS.map(([code, key]) => (
            <label key={code} className="w-check">
              <input
                type="radio"
                name="kind"
                value={code}
                checked={kind === code}
                onChange={() => setKind(code)}
              />
              {t(key)}
            </label>
          ))}
        </fieldset>
        <Input
          label={t('grievance.email')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Input label={t('grievance.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <Input
          label={t('grievance.target')}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        {kind === 'takedown_order' ? (
          <Input
            label={t('grievance.order')}
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          />
        ) : null}
        <div className="v-field">
          <label className="v-field__label" htmlFor={descriptionId}>
            {t('grievance.description')}
          </label>
          <textarea
            id={descriptionId}
            className="v-input w-textarea"
            minLength={10}
            maxLength={4000}
            rows={6}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {send.isError ? (
          <p className="v-field__error" role="alert">
            {t('common.error')}
          </p>
        ) : null}
        <Button type="submit" block disabled={!ready} loading={send.isPending}>
          {t('grievance.submit')}
        </Button>
      </form>
      <p className="w-muted">
        {t('grievance.officer', {
          name: NOTICE_PLACEHOLDERS.grievanceOfficer,
          email: NOTICE_PLACEHOLDERS.grievanceEmail,
        })}
      </p>
    </main>
  );
}
