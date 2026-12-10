// @ts-check
import { adminGetHostApplicationDocument } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * A Verified Organiser application's document (Phase 23 follow-up). It is stored sealed in
 * private storage and never has a public URL: nothing is fetched until the moderator asks, the
 * server decrypts it and logs the view (PII access log, purpose `event_host_review`, and the
 * audit log). The image is kept in memory only, as a data URL.
 * @param {{ client: import('@vouch/api-client').ApiClient, row: Record<string, unknown> }} props
 */
export function OrganiserDocument({ client, row }) {
  const [document, setDocument] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(false);
  const organisation = /** @type {{ hasDocument?: boolean } | null | undefined} */ (
    row.organisation
  );
  if (!organisation?.hasDocument) return null;
  if (document) {
    return (
      <div className="a-images">
        {document.document ? (
          <img
            className="a-thumb"
            src={`data:${document.document.contentType};base64,${document.document.base64}`}
            alt={t('admin.events.document')}
            width={160}
            height={200}
          />
        ) : (
          <p>{t('admin.events.documentGone')}</p>
        )}
      </div>
    );
  }
  return (
    <div className="a-images">
      <p className="a-muted">{t('admin.images.logged')}</p>
      <Button
        variant="ghost"
        onClick={() =>
          void adminGetHostApplicationDocument(client, {
            params: { id: String(row.applicationId) },
          })
            .then(setDocument)
            .catch(() => setError(true))
        }
      >
        {t('admin.events.showDocument')}
      </Button>
      {error ? <p role="alert">{t('common.error')}</p> : null}
    </div>
  );
}
