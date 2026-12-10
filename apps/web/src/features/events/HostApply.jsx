// @ts-check
import {
  codeKey,
  useApplyAsHost,
  useEventHost,
  useEventsConfig,
  useEventUpload,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Becoming a host: status, what is still missing, and the application (agreement version is
 * sent with it). The agreement text itself is a draft pending lawyer review.
 * @param {{ onBack: () => void }} props
 */
export function HostApply({ onBack }) {
  const host = useEventHost();
  const config = useEventsConfig();
  const apply = useApplyAsHost();
  const [hostType, setHostType] = useState(
    /** @type {'student_host' | 'verified_organiser'} */ ('student_host'),
  );
  const [bio, setBio] = useState('');
  const [picked, setPicked] = useState(/** @type {string[]} */ ([]));
  const [org, setOrg] = useState({ name: '', contact: '', registration: '' });
  const [accepted, setAccepted] = useState(false);
  const upload = useEventUpload();
  const [doc, setDoc] = useState(/** @type {File | null} */ (null));
  const data = host.data;
  if (!data) return <p>{t('events.loading')}</p>;
  const app = data.application;

  const status = data.paused
    ? 'events.apply.paused'
    : data.isHost
      ? 'events.apply.approved'
      : app?.status === 'pending'
        ? 'events.apply.pending'
        : app?.status === 'declined'
          ? 'events.apply.declined'
          : app?.status === 'needs_info'
            ? 'events.apply.needsInfo'
            : null;
  const canApply =
    !data.isHost && !data.paused && app?.status !== 'pending' && data.eligibility.eligible;
  const categories = (config.data?.categories ?? []).filter((/** @type {any} */ c) => c.available);
  const ready =
    accepted &&
    bio.trim() &&
    picked.length > 0 &&
    (hostType === 'student_host' || (org.name.trim() && org.contact.trim()));
  const submit = async () => {
    // The document goes to private storage first; only its upload id travels with the form.
    let documentUploadId;
    if (hostType === 'verified_organiser' && doc) {
      try {
        documentUploadId = await upload.mutateAsync({ purpose: 'event_organiser_doc', file: doc });
      } catch {
        return;
      }
    }
    apply.mutate(
      /** @type {any} */ ({
        hostType,
        bio: bio.trim(),
        categories: picked,
        agreementVersion: data.agreementVersion,
        accepted: true,
        ...(hostType === 'verified_organiser'
          ? {
              organisation: {
                name: org.name.trim(),
                contact: org.contact.trim(),
                ...(org.registration.trim() ? { registration: org.registration.trim() } : {}),
                ...(documentUploadId ? { documentUploadId } : {}),
              },
            }
          : {}),
      }),
    );
  };

  return (
    <div className="w-stack">
      <h1 className="w-title">{t('events.apply.title')}</h1>
      <p className="w-muted">{t('events.apply.intro')}</p>
      {status ? <p role="status">{tx(status)}</p> : null}
      {app?.decisionReason ? (
        <p>{t('events.apply.reason', { reason: app.decisionReason })}</p>
      ) : null}
      {data.isHost ? (
        <p className="w-muted">
          {t('events.apply.hosted', { count: data.eventsHosted })}
          {data.onProbation ? ` · ${t('events.apply.probation')}` : ''}
        </p>
      ) : null}
      {!data.eligibility.eligible && !data.isHost ? (
        <p role="note">
          {t('events.apply.missing', {
            items: data.eligibility.missing
              .map((/** @type {any} */ m) => tx(`events.apply.missing.${codeKey(m)}`))
              .join(', '),
          })}
        </p>
      ) : null}
      {canApply ? (
        <form
          className="w-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void submit();
          }}
        >
          <fieldset className="w-fieldset">
            <legend>{t('events.apply.type')}</legend>
            <label className="w-row">
              <input
                type="radio"
                name="host-type"
                checked={hostType === 'student_host'}
                onChange={() => setHostType('student_host')}
              />
              {t('events.apply.typeStudent')}
            </label>
            <label className="w-row">
              <input
                type="radio"
                name="host-type"
                checked={hostType === 'verified_organiser'}
                onChange={() => setHostType('verified_organiser')}
              />
              {t('events.apply.typeOrganiser')}
            </label>
          </fieldset>
          <label className="w-stack">
            {t('events.apply.bio')}
            <textarea
              className="v-input"
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </label>
          <fieldset className="w-fieldset">
            <legend>{t('events.apply.categories')}</legend>
            {categories.map((/** @type {any} */ c) => (
              <label key={c.key} className="w-row">
                <input
                  type="checkbox"
                  checked={picked.includes(c.key)}
                  onChange={(e) =>
                    setPicked(
                      e.target.checked ? [...picked, c.key] : picked.filter((k) => k !== c.key),
                    )
                  }
                />
                {c.emoji} {c.label}
              </label>
            ))}
          </fieldset>
          {hostType === 'verified_organiser' ? (
            <>
              <Input
                label={t('events.apply.orgName')}
                value={org.name}
                onChange={(e) => setOrg({ ...org, name: e.target.value })}
              />
              <Input
                label={t('events.apply.orgContact')}
                value={org.contact}
                onChange={(e) => setOrg({ ...org, contact: e.target.value })}
              />
              <Input
                label={t('events.apply.orgRegistration')}
                value={org.registration}
                onChange={(e) => setOrg({ ...org, registration: e.target.value })}
              />
              <label className="w-stack">
                {t('events.apply.doc')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setDoc(e.target.files?.[0] ?? null)}
                />
              </label>
              <p className="w-muted">{t('events.apply.docHelp')}</p>
              {upload.isError ? <p role="alert">{t('events.apply.docFailed')}</p> : null}
            </>
          ) : null}
          <p className="w-muted">{t('events.apply.agreementDraft')}</p>
          <label className="w-row">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            {t('events.apply.agreement', { version: data.agreementVersion })}
          </label>
          {apply.isError ? <p role="alert">{t('events.apply.error')}</p> : null}
          <Button type="submit" disabled={!ready} loading={apply.isPending || upload.isPending}>
            {t('events.apply.submit')}
          </Button>
        </form>
      ) : null}
      <Button variant="secondary" onClick={onBack}>
        {t('events.back')}
      </Button>
    </div>
  );
}
