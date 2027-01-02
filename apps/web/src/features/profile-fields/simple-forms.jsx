// @ts-check
import { profileErrorKey, useProfileCatalog, useUpdateProfile } from '@vouch/features-core';
import { enumLabel, t } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useId, useState } from 'react';
import { GENDERS } from './forms.jsx';

/**
 * Phase 33 (`onboarding.simple.v1`): tap choices. Every option is a big button that shows its
 * state with `aria-pressed`, so choosing is one tap and nothing is typed.
 * @template {string | number} V
 * @param {{ legend: string, options: readonly V[], chosen: readonly V[], label: (v: V) => string, onToggle: (v: V) => void }} props
 */
export function TapChoices({ legend, options, chosen, label, onToggle }) {
  const id = useId();
  return (
    <fieldset className="w-fieldset" aria-labelledby={id}>
      <legend id={id} className="v-field__label">
        {legend}
      </legend>
      <div className="w-tapchips">
        {options.map((option) => (
          <button
            key={String(option)}
            type="button"
            className="w-tapchip"
            aria-pressed={chosen.includes(option)}
            onClick={() => onToggle(option)}
          >
            {label(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** @param {{ error: unknown }} props */
function ErrorLine({ error }) {
  const key = profileErrorKey(error);
  return key ? (
    <p className="v-field__error" role="alert">
      {t(key)}
    </p>
  ) : null;
}

/**
 * Step 1: first name (only when sign-up did not give one) and gender, by tapping.
 * @param {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void }} props
 */
export function SimpleBasicsForm({ profile, onSaved }) {
  const update = useUpdateProfile();
  const askName = !profile.name;
  const [name, setName] = useState(profile.name ?? '');
  const [gender, setGender] = useState(/** @type {number | null} */ (profile.gender));
  const valid = name.trim().length > 0 && gender !== null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        update.mutate(
          {
            ...(askName ? { name: name.trim() } : {}),
            gender: /** @type {any} */ (gender),
          },
          { onSuccess: () => onSaved?.() },
        );
      }}
    >
      {askName ? (
        <Input
          label={t('profile.name.label')}
          value={name}
          maxLength={50}
          autoComplete="given-name"
          onChange={(event) => setName(event.target.value)}
        />
      ) : null}
      <TapChoices
        legend={t('profile.gender.label')}
        options={GENDERS.map(([code]) => code)}
        chosen={gender === null ? [] : [gender]}
        label={(code) => t(GENDERS.find(([c]) => c === code)?.[1] ?? 'gender.woman')}
        onToggle={(code) => setGender(code)}
      />
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={!valid}>
        {t('common.continue')}
      </Button>
    </form>
  );
}

/**
 * Step 2: who to meet and what you are looking for, on one screen and saved together.
 * @param {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void }} props
 */
export function SimpleMatchForm({ profile, onSaved }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [meet, setMeet] = useState(/** @type {number[]} */ ([...profile.interestedIn]));
  const [lookingFor, setLookingFor] = useState(
    /** @type {string | null} */ (profile.lookingFor ?? null),
  );
  const valid = meet.length > 0 && lookingFor !== null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        update.mutate(
          {
            interestedIn: /** @type {any} */ (meet.toSorted()),
            lookingFor: /** @type {any} */ (lookingFor),
          },
          { onSuccess: () => onSaved?.() },
        );
      }}
    >
      <TapChoices
        legend={t('simple.onboarding.match.meet')}
        options={GENDERS.map(([code]) => code)}
        chosen={meet}
        label={(code) => t(GENDERS.find(([c]) => c === code)?.[1] ?? 'gender.woman')}
        onToggle={(code) =>
          setMeet(meet.includes(code) ? meet.filter((c) => c !== code) : [...meet, code])
        }
      />
      <TapChoices
        legend={t('simple.onboarding.match.lookingFor')}
        options={/** @type {readonly string[]} */ (catalog.data?.lookingFor ?? [])}
        chosen={lookingFor ? [lookingFor] : []}
        label={(value) => enumLabel('lookingFor', value)}
        onToggle={(value) => setLookingFor(value)}
      />
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={!valid}>
        {t('common.continue')}
      </Button>
    </form>
  );
}
