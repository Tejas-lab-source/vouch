// @ts-check
import { adminGetPostHistory } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/** @param {{ type: 'user', userId: string | null } | { type: 'staff', staffId: string }} who */
const name = (who) =>
  who.type === 'staff'
    ? t('admin.clubs.staff', { id: who.staffId })
    : (who.userId ?? t('admin.clubs.erased'));

/**
 * Who wrote a club post and every version (admins only, Phase 15B, ADR 0044). Each view is
 * audited; posters stay anonymous everywhere else.
 * @param {{ client: import('@vouch/api-client').ApiClient, row: Record<string, unknown> }} props
 */
export function PostHistory({ client, row }) {
  const [history, setHistory] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(false);
  if (!history) {
    return (
      <>
        <Button
          variant="ghost"
          onClick={() =>
            void adminGetPostHistory(client, { params: { id: String(row.postId) } })
              .then(setHistory)
              .catch(() => setError(true))
          }
        >
          {t('admin.clubs.history')}
        </Button>
        {error ? <p role="alert">{t('common.error')}</p> : null}
      </>
    );
  }
  return (
    <div className="a-history">
      <p>
        {t('admin.clubs.author')}: <code>{name(history.author)}</code>
      </p>
      <ol>
        {history.versions.map((/** @type {any} */ v) => (
          <li key={v.at}>
            <time dateTime={v.at}>{new Date(v.at).toLocaleString()}</time> —{' '}
            <code>{name(v.editor)}</code>
            <pre className="a-json" tabIndex={0} aria-label={t('admin.clubs.version')}>
              {JSON.stringify(v.snapshot, null, 2)}
            </pre>
          </li>
        ))}
      </ol>
    </div>
  );
}
