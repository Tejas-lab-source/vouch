// @ts-check
import { useAppeal } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router';

/**
 * A ban appeal (Phase 15A, ADR 0035). Reached from sign-in when the account is banned; the
 * appeal-only token comes in the navigation state (memory only, never stored or in the URL).
 */
export function AppealPage() {
  const location = useLocation();
  const token = /** @type {string | null} */ (location.state?.appealToken ?? null);
  const { status, submit } = useAppeal(token);
  const [statement, setStatement] = useState('');
  const id = useId();
  if (!token || status.isError) {
    return (
      <main className="w-page">
        <p>{t('appeal.expired')}</p>
        <Link to="/sign-in">{t('appeal.signIn')}</Link>
      </main>
    );
  }
  const current = submit.isSuccess ? 'pending' : status.data?.status;
  return (
    <main className="w-page w-notice">
      <h1 className="w-title">{t('appeal.title')}</h1>
      {current === 'pending' ? <p role="status">{t('appeal.pending')}</p> : null}
      {current === 'upheld' ? <p role="status">{t('appeal.upheld')}</p> : null}
      {current === 'overturned' ? (
        <p role="status">
          {t('appeal.overturned')} <Link to="/sign-in">{t('appeal.signIn')}</Link>
        </p>
      ) : null}
      {current === 'none' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (statement.trim().length >= 10) submit.mutate(statement);
          }}
        >
          <p>{t('appeal.body')}</p>
          <div className="v-field">
            <label className="v-field__label" htmlFor={id}>
              {t('appeal.statement')}
            </label>
            <textarea
              id={id}
              className="v-input w-textarea"
              minLength={10}
              maxLength={2000}
              rows={6}
              value={statement}
              onChange={(event) => setStatement(event.target.value)}
            />
          </div>
          {submit.isError ? <p role="alert">{t('common.error')}</p> : null}
          <Button
            type="submit"
            block
            disabled={statement.trim().length < 10}
            loading={submit.isPending}
          >
            {t('appeal.submit')}
          </Button>
        </form>
      ) : null}
    </main>
  );
}
