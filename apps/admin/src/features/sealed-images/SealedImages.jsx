// @ts-check
import { adminGetVerificationImage, adminGetVerificationRequestImage } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/** Labels for the encrypted verification images (Phase 15A). */
const KIND_LABELS = new Map([
  ['id_front', 'admin.images.idFront'],
  ['id_back', 'admin.images.idBack'],
  ['selfie', 'admin.images.selfie'],
  ['reference', 'admin.images.reference'],
  ['liveness', 'admin.images.liveness'],
]);

/**
 * The encrypted images of a verification review (Phase 15A, ADR 0032). Nothing is fetched
 * until the moderator asks; each view is decrypted on the server and written to the PII access
 * log and the audit log. Images stay in memory only.
 * A face check request in review (`requestId`) has one image, its best frame (ADR 0035).
 * @param {{ client: import('@vouch/api-client').ApiClient, row: Record<string, unknown> }} props
 */
export function SealedImages({ client, row }) {
  const kinds = /** @type {string[]} */ (Array.isArray(row.images) ? row.images : []);
  const [shown, setShown] = useState(/** @type {Map<string, string>} */ (new Map()));
  const [error, setError] = useState(false);
  if (kinds.length === 0) return null;
  /** @param {string} kind */
  const show = async (kind) => {
    setError(false);
    try {
      const image = row.requestId
        ? await adminGetVerificationRequestImage(client, { params: { id: String(row.requestId) } })
        : await adminGetVerificationImage(client, {
            params: { id: String(row.reviewId), kind: /** @type {any} */ (kind) },
          });
      setShown(new Map(shown).set(kind, `data:${image.contentType};base64,${image.base64}`));
    } catch {
      setError(true);
    }
  };
  return (
    <div className="a-images">
      <p className="a-muted">{t('admin.images.logged')}</p>
      {kinds.map((kind) => {
        const label = t(/** @type {any} */ (KIND_LABELS.get(kind) ?? 'admin.images.idFront'));
        const src = shown.get(kind);
        return src ? (
          <img key={kind} className="a-thumb" src={src} alt={label} width={160} height={200} />
        ) : (
          <Button key={kind} variant="ghost" onClick={() => void show(kind)}>
            {t('admin.images.show', { what: label })}
          </Button>
        );
      })}
      {error ? <p role="alert">{t('common.error')}</p> : null}
    </div>
  );
}
