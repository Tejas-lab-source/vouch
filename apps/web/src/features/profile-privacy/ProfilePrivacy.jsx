// @ts-check
import {
  PREVIEW_FIELDS,
  unavailableKey,
  useProfilePreview,
  useProfilePrivacy,
  useSetProfilePrivacy,
  useSnoozePrivacyPrompt,
  verifyHref,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Icon, Lock, Skeleton } from '@vouch/ui-web';
import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';

/**
 * The two choices with a visual example of what others see (ADR 0080). Nothing is preselected
 * when `value` is null.
 * @param {{ value: 'public' | 'private' | null, onChoose: (mode: 'public' | 'private') => void, privateAvailable: boolean, unavailableReason: import('@vouch/features-core').ProfilePrivacy['unavailableReason'], disabled?: boolean }} props
 */
export function ModeChoice({ value, onChoose, privateAvailable, unavailableReason, disabled }) {
  const name = useId();
  const reasonId = useId();
  const here = useLocation().pathname;
  /** @type {Array<{ mode: 'public' | 'private', locked: boolean }>} */
  const options = [
    { mode: 'public', locked: false },
    { mode: 'private', locked: !privateAvailable },
  ];
  return (
    <fieldset className="w-privacy__choice">
      <legend className="v-field__label">{t('privacy.title')}</legend>
      {options.map(({ mode, locked }) => (
        <label key={mode} className="w-privacy__option" data-selected={value === mode}>
          <input
            type="radio"
            name={name}
            value={mode}
            checked={value === mode}
            disabled={disabled || locked}
            aria-describedby={locked ? reasonId : undefined}
            onChange={() => onChoose(mode)}
          />
          <span className="w-privacy__option-title">{t(`privacy.${mode}.title`)}</span>
          <span className="v-field__hint">{t(`privacy.${mode}.body`)}</span>
          <span className="w-privacy__example" aria-label={t('privacy.example.label')}>
            {mode === 'private' ? <Icon icon={Lock} size={16} /> : null}
            {t(`privacy.example.${mode}`)}
          </span>
        </label>
      ))}
      {!privateAvailable ? (
        <p id={reasonId} className="v-field__hint">
          {t(unavailableKey(unavailableReason))}
        </p>
      ) : null}
      {unavailableReason === 'no_face_verification' ? (
        <Link className="v-button v-button--secondary" to={verifyHref(here)}>
          {t('privacy.verifyFace')}
        </Link>
      ) : null}
    </fieldset>
  );
}

/**
 * Onboarding: the visibility choice. Nothing is chosen at first, and the screen reports
 * `onDone` only after the server has saved the choice.
 * @param {{ onDone?: () => void }} props
 */
export function OnboardingPrivacyChoice({ onDone }) {
  const privacy = useProfilePrivacy();
  const save = useSetProfilePrivacy();
  if (!privacy.data) return <Skeleton height={120} />;
  const data = privacy.data;
  // Flag off: no choice to make.
  if (!data.enabled) return null;
  return (
    <div>
      <h2 className="w-subtitle">{t('onboarding.privacy.title')}</h2>
      <p>{t('privacy.intro')}</p>
      <ModeChoice
        value={data.mode}
        privateAvailable={data.privateAvailable}
        unavailableReason={data.unavailableReason}
        disabled={save.isPending}
        onChoose={(mode) => save.mutate({ mode }, { onSuccess: () => onDone?.() })}
      />
      {data.mode === null ? <p role="status">{t('privacy.choose')}</p> : null}
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('privacy.error.noCover')}
        </p>
      ) : null}
    </div>
  );
}

/** Settings → Privacy: mode, preview fields, cover photo and "See as others see you". */
export function ProfilePrivacySettings() {
  const privacy = useProfilePrivacy();
  const save = useSetProfilePrivacy();
  const [previewing, setPreviewing] = useState(false);
  if (!privacy.data) return <Skeleton height={120} />;
  const data = privacy.data;
  if (!data.enabled) return <p className="v-field__hint">{t('privacy.disabled')}</p>;
  const visible = new Set(data.visibleFields);
  return (
    <div className="w-stack">
      <ModeChoice
        value={data.mode}
        privateAvailable={data.privateAvailable}
        unavailableReason={data.unavailableReason}
        disabled={save.isPending}
        onChoose={(mode) => save.mutate({ mode })}
      />
      {data.movePending ? <p role="status">{t('privacy.moving')}</p> : null}
      {data.mode === 'private' ? (
        <>
          <fieldset>
            <legend className="w-subtitle">{t('privacy.fields.title')}</legend>
            <p className="v-field__hint">{t('privacy.fields.body')}</p>
            {PREVIEW_FIELDS.map((field) => (
              <label key={field} className="w-check">
                <input
                  type="checkbox"
                  checked={visible.has(field)}
                  disabled={save.isPending}
                  onChange={(e) => {
                    const next = new Set(visible);
                    if (e.target.checked) next.add(field);
                    else next.delete(field);
                    save.mutate({ visibleFields: PREVIEW_FIELDS.filter((f) => next.has(f)) });
                  }}
                />
                {t(`privacy.field.${field}`)}
              </label>
            ))}
            <p className="v-field__hint">{t('privacy.fields.styleNote')}</p>
          </fieldset>
          <fieldset>
            <legend className="w-subtitle">{t('privacy.cover.title')}</legend>
            <p className="v-field__hint">{t('privacy.cover.body')}</p>
            <CoverPicker data={data} onPick={(id) => save.mutate({ coverPhotoId: id })} />
          </fieldset>
        </>
      ) : null}
      <p className="v-field__hint">{t('privacy.limit.note')}</p>
      <p className="v-field__hint">
        <strong>{t('privacy.help.draft')}.</strong> {t('privacy.help.body')}
      </p>
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('privacy.error.noCover')}
        </p>
      ) : null}
      {data.mode !== null ? (
        <Button
          variant="secondary"
          aria-expanded={previewing}
          onClick={() => setPreviewing(!previewing)}
        >
          {t('privacy.preview.button')}
        </Button>
      ) : null}
      {previewing ? <PreviewPanel /> : null}
    </div>
  );
}

/** Only photos the server says can be the cover are offered. @param {{ data: import('@vouch/features-core').ProfilePrivacy, onPick: (id: string) => void }} props */
function CoverPicker({ data, onPick }) {
  if (data.eligiblePhotoIds.length === 0) return <p>{t('privacy.cover.none')}</p>;
  return (
    <ul className="w-privacy__covers">
      {data.eligiblePhotoIds.map((/** @type {string} */ id) => (
        <li key={id}>
          <Button
            variant={id === data.coverPhotoId ? 'primary' : 'secondary'}
            aria-pressed={id === data.coverPhotoId}
            onClick={() => onPick(id)}
          >
            {id === data.coverPhotoId ? t('privacy.cover.current') : t('privacy.cover.choose')}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** "See as others see you": the server's own preview card, refetched if a photo URL expired. */
function PreviewPanel() {
  const preview = useProfilePreview();
  if (!preview.data) return <Skeleton height={200} />;
  return (
    <section aria-label={t('privacy.preview.title')}>
      <h3 className="w-subtitle">{t('privacy.preview.title')}</h3>
      <ProfileCard
        card={preview.data}
        headingLevel={3}
        onPhotoError={() => void preview.refetch()}
      />
    </section>
  );
}

/** The one-time prompt for existing users (ADR 0086). Shown only while the server says it is due. */
export function PrivacyPrompt() {
  const privacy = useProfilePrivacy();
  const snooze = useSnoozePrivacyPrompt();
  if (!privacy.data?.enabled || !privacy.data.promptDue) return null;
  return (
    <div className="w-banner" role="region" aria-label={t('privacy.prompt.title')}>
      <h2 className="w-subtitle">{t('privacy.prompt.title')}</h2>
      <p>{t('privacy.prompt.body')}</p>
      <div className="w-row">
        <a className="v-button v-button--primary" href="/settings">
          {t('privacy.prompt.review')}
        </a>
        <Button variant="ghost" loading={snooze.isPending} onClick={() => snooze.mutate()}>
          {t('privacy.prompt.later')}
        </Button>
      </div>
    </div>
  );
}
