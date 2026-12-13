// @ts-check
import {
  useClubCategories,
  useClubAccessUpload,
  useClubFeedEnabled,
  useCollegeClubs,
  useMyClubAccess,
  useRenewClubAccess,
  useRequestClubAccess,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Button,
  Card,
  Input,
  ListItem,
  Skeleton,
  StatusBadge,
  Toast,
  EmptyState,
} from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { captchaToken } from '../../shared/lib/captcha.js';

const STATUS = /** @type {const} */ ({
  pending: ['pending', 'clubAccess.status.pending'],
  approved: ['approved', 'clubAccess.status.approved'],
  rejected: ['rejected', 'clubAccess.status.rejected'],
  withdrawn: ['rejected', 'clubAccess.status.withdrawn'],
});

/** @param {string} iso */
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/**
 * Account → "Get club access" (Phase 15B, ADR 0043): my grants (with renewal), my requests
 * (with the team's reasons) and the request form.
 */
export function ClubAccessPage() {
  const enabled = useClubFeedEnabled();
  const access = useMyClubAccess();
  const renew = useRenewClubAccess();
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (access.isLoading || !access.data) return <Skeleton height={200} />;
  const { requests, grants, eligible, guidelinesVersion } = access.data;
  const open = requests.some((/** @type {any} */ r) => r.status === 'pending');

  return (
    <div className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('clubAccess.title')}</h1>
      <p className="w-muted">{t('clubAccess.intro')}</p>
      {grants.length > 0 ? (
        <Card as="section" aria-labelledby="ca-clubs">
          <h2 id="ca-clubs" className="w-subtitle">
            {t('clubAccess.yourClubs')}
          </h2>
          <ul className="w-list">
            {grants.map((/** @type {any} */ g) => (
              <li key={g.grantId} className="w-list__row">
                <ListItem
                  title={g.club.name}
                  subtitle={t('clubAccess.expires', { date: day(g.expiresAt) })}
                />
                <Link to={`/club-posting/${g.club.clubId}`}>{t('clubAccess.post')}</Link>
                {g.renewable ? (
                  <Button
                    variant="secondary"
                    loading={renew.isPending}
                    onClick={() =>
                      renew.mutate({
                        grantId: g.grantId,
                        roleInClub: 'Officer',
                        guidelinesVersion,
                      })
                    }
                  >
                    {t('clubAccess.renew')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {renew.isSuccess ? <Toast message={t('clubAccess.renewSent')} tone="success" /> : null}
        </Card>
      ) : null}
      {requests.length > 0 ? (
        <Card as="section" aria-labelledby="ca-requests">
          <h2 id="ca-requests" className="w-subtitle">
            {t('clubAccess.requests')}
          </h2>
          <ul className="w-list">
            {requests.map((/** @type {any} */ r) => {
              const [tone, key] = STATUS[/** @type {keyof typeof STATUS} */ (r.status)];
              return (
                <li key={r.requestId} className="w-list__row">
                  <ListItem
                    title={r.club.name}
                    subtitle={
                      r.decisionReason
                        ? t('clubAccess.reason', { reason: r.decisionReason })
                        : day(r.createdAt)
                    }
                    trailing={<StatusBadge status={tone}>{t(key)}</StatusBadge>}
                  />
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
      {eligible !== 'ok' ? (
        <Toast
          tone="error"
          message={t(
            eligible === 'graduation_lapsed'
              ? 'clubAccess.graduationLapsed'
              : 'clubAccess.notEligible',
          )}
        />
      ) : open ? (
        <p className="w-muted">{t('clubAccess.open')}</p>
      ) : (
        <RequestForm guidelinesVersion={guidelinesVersion} />
      )}
    </div>
  );
}

/** @param {{ guidelinesVersion: string }} props */
function RequestForm({ guidelinesVersion }) {
  // Phase 26: the Phase 15B categories while clubs.v1 is off.
  const categories = useClubCategories();
  const request = useRequestClubAccess();
  const upload = useClubAccessUpload();
  const [mode, setMode] = useState(/** @type {'existing' | 'new'} */ ('existing'));
  const [q, setQ] = useState('');
  const clubs = useCollegeClubs(q);
  const [clubId, setClubId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('other');
  const [about, setAbout] = useState('');
  const [role, setRole] = useState('');
  const [link, setLink] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [proof, setProof] = useState(/** @type {File | null} */ (null));
  const [logo, setLogo] = useState(/** @type {File | null} */ (null));
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const busy = request.isPending || upload.isPending;

  if (request.isSuccess) return <Toast message={t('clubAccess.form.sent')} tone="success" />;

  /** @param {import('react').FormEvent} event */
  async function submit(event) {
    event.preventDefault();
    setError(null);
    try {
      const proofUploadId = proof
        ? await upload.mutateAsync({ purpose: 'club_proof', file: proof })
        : undefined;
      const logoUploadId =
        mode === 'new' && logo
          ? await upload.mutateAsync({ purpose: 'club_logo', file: logo })
          : undefined;
      await request.mutateAsync(
        /** @type {any} */ ({
          ...(mode === 'existing'
            ? { clubId }
            : {
                proposed: {
                  name,
                  category,
                  about,
                  ...(logoUploadId ? { logoUploadId } : {}),
                },
              }),
          roleInClub: role,
          clubLink: link,
          coordinatorName,
          coordinatorEmail,
          ...(proofUploadId ? { proofUploadId } : {}),
          guidelinesVersion,
          turnstileToken: await captchaToken(),
        }),
      );
    } catch (err) {
      const code = /** @type {any} */ (err)?.code;
      setError(
        code === 'CLUB_POSTERS_FULL'
          ? t('clubAccess.form.full')
          : (/** @type {any} */ (err)?.message ?? t('common.error')),
      );
    }
  }

  return (
    <Card as="section" aria-labelledby="ca-form">
      <h2 id="ca-form" className="w-subtitle">
        {t('clubAccess.form.title')}
      </h2>
      <form className="w-stack" onSubmit={(e) => void submit(e)}>
        <div className="w-segmented" role="group">
          {
            /** @type {const} */ (['existing', 'new']).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                className={`w-segmented__item${mode === m ? ' w-segmented__item--on' : ''}`}
                onClick={() => setMode(m)}
              >
                {t(m === 'existing' ? 'clubAccess.form.existing' : 'clubAccess.form.new')}
              </button>
            ))
          }
        </div>
        {mode === 'existing' ? (
          <>
            <Input
              label={t('clubAccess.form.search')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <fieldset className="w-fieldset">
              <legend>{t('clubAccess.form.pick')}</legend>
              {(clubs.data ?? []).length === 0 ? (
                <p className="w-muted">{t('clubAccess.form.noClubs')}</p>
              ) : (
                (clubs.data ?? []).map((/** @type {any} */ c) => (
                  <label key={c.clubId} className="w-check">
                    <input
                      type="radio"
                      name="club"
                      checked={clubId === c.clubId}
                      onChange={() => setClubId(c.clubId)}
                      required
                    />
                    {c.name}
                  </label>
                ))
              )}
            </fieldset>
          </>
        ) : (
          <>
            <Input
              label={t('clubAccess.form.name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={80}
            />
            <label className="v-field">
              <span className="v-field__label">{t('clubAccess.form.category')}</span>
              <select
                className="v-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {categories.map(([value, key]) => (
                  <option key={value} value={value}>
                    {t(key)}
                  </option>
                ))}
              </select>
            </label>
            <label className="v-field">
              <span className="v-field__label">{t('clubAccess.form.about')}</span>
              <textarea
                className="w-textarea"
                maxLength={1000}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
              />
            </label>
            <label className="v-field">
              <span className="v-field__label">{t('clubAccess.form.logo')}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setLogo(e.target.files?.[0] ?? null)}
              />
            </label>
          </>
        )}
        <Input
          label={t('clubAccess.form.role')}
          value={role}
          onChange={(e) => setRole(e.target.value)}
          required
          minLength={2}
          maxLength={80}
        />
        <Input
          label={t('clubAccess.form.link')}
          hint={t('clubAccess.form.linkHint')}
          type="url"
          pattern="https://.+"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          required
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
        <label className="v-field">
          <span className="v-field__label">{t('clubAccess.form.proof')}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setProof(e.target.files?.[0] ?? null)}
          />
          <span className="v-field__hint">{t('clubAccess.form.proofHint')}</span>
        </label>
        <label className="w-check">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            required
          />
          {t('clubAccess.form.guidelines', { version: guidelinesVersion })}
        </label>
        <Link to="/club-guidelines">{t('clubAccess.form.readGuidelines')}</Link>
        {error ? <Toast message={error} tone="error" /> : null}
        <Button type="submit" loading={busy} disabled={!agreed || (mode === 'existing' && !clubId)}>
          {upload.isPending ? t('clubAccess.form.uploading') : t('clubAccess.form.send')}
        </Button>
      </form>
    </Card>
  );
}
