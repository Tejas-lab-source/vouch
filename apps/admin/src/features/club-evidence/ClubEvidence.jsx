// @ts-check
import { adminGetClubRequestEvidence } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * A club access request's sealed evidence (Phase 15B, ADR 0043): the faculty coordinator and
 * the proof. Nothing is fetched until the moderator asks; each view is decrypted on the server
 * and logged (PII access log, purpose `club_review`, and the audit log). Kept in memory only.
 * @param {{ client: import('@vouch/api-client').ApiClient, row: Record<string, unknown> }} props
 */
export function ClubEvidence({ client, row }) {
  const [evidence, setEvidence] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(false);
  if (!row.hasProof && !row.hasCoordinator) return null;
  if (evidence) {
    return (
      <div className="a-images">
        {evidence.coordinator ? (
          <p>
            {t('admin.clubs.coordinator')}: {evidence.coordinator.name} &lt;
            {evidence.coordinator.email}&gt;
          </p>
        ) : null}
        {evidence.proof ? (
          <img
            className="a-thumb"
            src={`data:${evidence.proof.contentType};base64,${evidence.proof.base64}`}
            alt={t('admin.clubs.proof')}
            width={160}
            height={200}
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="a-images">
      <p className="a-muted">{t('admin.images.logged')}</p>
      <Button
        variant="ghost"
        onClick={() =>
          void adminGetClubRequestEvidence(client, { params: { id: String(row.requestId) } })
            .then(setEvidence)
            .catch(() => setError(true))
        }
      >
        {t('admin.clubs.showEvidence')}
      </Button>
      {error ? <p role="alert">{t('common.error')}</p> : null}
    </div>
  );
}
