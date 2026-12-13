// @ts-check
import {
  claimReady,
  useClubAccessUpload,
  useMyClubAccess,
  useRequestClubAccess,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Input } from '@vouch/ui-web';
import { useState } from 'react';
import { captchaToken } from '../../shared/lib/captcha.js';

/**
 * Phase 26 (stage E): claim an unclaimed club page. A proof photo is required, a short note and
 * the club's link are optional; staff check it, then the club is active and I am its admin.
 * The faculty coordinator's name and email go to staff only.
 * @param {{ club: { clubId: string, name: string } }} props
 */
export function ClaimClubForm({ club }) {
  const access = useMyClubAccess();
  const request = useRequestClubAccess();
  const upload = useClubAccessUpload();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [proof, setProof] = useState(/** @type {File | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const busy = request.isPending || upload.isPending;
  const pending = (access.data?.requests ?? []).some(
    (/** @type {any} */ r) => r.status === 'pending',
  );

  if (request.isSuccess) {
    return (
      <p role="status" className="w-muted">
        {t('clubs.claim.sent')}
      </p>
    );
  }
  if (pending) return <p className="w-muted">{t('clubs.claim.pending')}</p>;
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('clubs.claim.button')}
      </Button>
    );
  }
  const ready = claimReady({
    proofUploadId: proof ? 'chosen' : null,
    roleInClub: role,
    coordinatorName,
    coordinatorEmail,
  });

  /** @param {import('react').FormEvent} event */
  async function submit(event) {
    event.preventDefault();
    setError(null);
    if (!proof || !access.data) return;
    try {
      const proofUploadId = await upload.mutateAsync({ purpose: 'club_proof', file: proof });
      await request.mutateAsync(
        /** @type {any} */ ({
          clubId: club.clubId,
          roleInClub: role.trim(),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(link.trim() ? { clubLink: link.trim() } : {}),
          coordinatorName: coordinatorName.trim(),
          coordinatorEmail: coordinatorEmail.trim(),
          proofUploadId,
          guidelinesVersion: access.data.guidelinesVersion,
          turnstileToken: await captchaToken(),
        }),
      );
    } catch (err) {
      const reason = /** @type {any} */ (err)?.details?.reason;
      setError(
        reason === 'other_campus'
          ? t('clubs.claim.otherCampus')
          : (/** @type {any} */ (err)?.message ?? t('common.error')),
      );
    }
  }

  return (
    <Card as="section" aria-labelledby="claim-title" className="w-stack">
      <h2 id="claim-title" className="w-subtitle">
        {t('clubs.claim.title', { name: club.name })}
      </h2>
      <p className="w-muted">{t('clubs.claim.intro')}</p>
      <form className="w-stack" onSubmit={(e) => void submit(e)}>
        <label className="v-field">
          <span className="v-field__label">{t('clubs.claim.proof')}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required
            onChange={(e) => setProof(e.target.files?.[0] ?? null)}
          />
          <span className="v-field__hint">{t('clubAccess.form.proofHint')}</span>
        </label>
        <Input
          label={t('clubAccess.form.role')}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          required
          minLength={2}
          maxLength={80}
        />
        <label className="v-field">
          <span className="v-field__label">{t('clubs.claim.note')}</span>
          <textarea
            className="w-textarea"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <Input
          label={t('clubs.claim.link')}
          type="url"
          pattern="https://.+"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <Input
          label={t('clubAccess.form.coordinatorName')}
          value={coordinatorName}
          onChange={(e) => setCoordinatorName(e.target.value)}
          required
          minLength={2}
        />
        <Input
          label={t('clubAccess.form.coordinatorEmail')}
          hint={t('clubAccess.form.coordinatorHint')}
          type="email"
          value={coordinatorEmail}
          onChange={(e) => setCoordinatorEmail(e.target.value)}
          required
        />
        {error ? (
          <p role="alert" className="v-field__error">
            {error}
          </p>
        ) : null}
        <div className="w-row">
          <Button type="submit" loading={busy} disabled={!ready}>
            {t('clubs.claim.send')}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
