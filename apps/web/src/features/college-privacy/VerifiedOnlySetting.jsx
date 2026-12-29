// @ts-check
import {
  useDiscoverySettings,
  useSetDiscoverySettings,
  useStudentStatus,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useId } from 'react';

/**
 * Phase 30 (ADR 0139, decision 1, A4): "Only show verified students". Off by default, and it
 * works both ways (the server applies it to Discover in both directions). Offered to verified
 * students only.
 */
export function VerifiedOnlySetting() {
  const settings = useDiscoverySettings();
  const student = useStudentStatus();
  const save = useSetDiscoverySettings();
  const hint = useId();
  if (!settings.data || student.data?.studentVerified !== true) return null;
  if (settings.data.verifiedStudentsOnly === undefined) return null;
  const value = save.isPending
    ? (save.variables?.verifiedStudentsOnly ?? settings.data.verifiedStudentsOnly)
    : settings.data.verifiedStudentsOnly;
  return (
    <div className="v-field">
      <label className="w-check">
        <input
          type="checkbox"
          role="switch"
          aria-describedby={hint}
          checked={value}
          disabled={save.isPending}
          onChange={(event) => save.mutate({ verifiedStudentsOnly: event.target.checked })}
        />
        <span>{t('student.verifiedOnly.label')}</span>
      </label>
      <p id={hint} className="v-field__hint">
        {t('student.verifiedOnly.hint')}
      </p>
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Phase 30 (A4): the one-time notice about face-verified members, with the switch, shown
 * before a student sees any face-verified account (the server keeps them out until it is seen).
 */
export function FaceAccountsNotice() {
  const settings = useDiscoverySettings();
  const save = useSetDiscoverySettings();
  if (!settings.data?.faceNoticeDue) return null;
  /** @param {boolean} only */
  const choose = (only) => save.mutate({ verifiedStudentsOnly: only, faceNoticeSeen: true });
  return (
    <section className="w-status-card" role="region" aria-labelledby="face-notice-title">
      <h2 id="face-notice-title" className="w-subtitle">
        {t('student.notice.title')}
      </h2>
      <p>{t('student.notice.body')}</p>
      <div className="w-row">
        <Button loading={save.isPending} onClick={() => choose(false)}>
          {t('student.notice.everyone')}
        </Button>
        <Button variant="ghost" disabled={save.isPending} onClick={() => choose(true)}>
          {t('student.notice.only')}
        </Button>
      </div>
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </section>
  );
}
