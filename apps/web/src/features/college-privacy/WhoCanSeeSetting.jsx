// @ts-check
import { useDiscoverySettings, useSetDiscoverySettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton } from '@vouch/ui-web';
import { useId } from 'react';

/**
 * Phase 24 (ADR 0115, D5, D14): "Who can see my profile". "Only my college" also locks the
 * Discover filter to my college and keeps me on my campus; the server applies both.
 */
export function WhoCanSeeSetting() {
  const settings = useDiscoverySettings();
  const save = useSetDiscoverySettings();
  const name = useId();
  const hint = useId();
  if (!settings.data) return <Skeleton height={88} />;
  const value = save.isPending
    ? (save.variables?.collegeVisibility ?? settings.data.collegeVisibility)
    : settings.data.collegeVisibility;
  return (
    <fieldset className="w-fieldset" aria-describedby={hint}>
      <legend className="v-field__label">{t('settings.privacy.whoCanSee')}</legend>
      {
        /** @type {const} */ (['all_colleges', 'my_college']).map((option) => (
          <label key={option} className="w-check">
            <input
              type="radio"
              name={name}
              checked={value === option}
              disabled={save.isPending}
              onChange={() => save.mutate({ collegeVisibility: option })}
            />
            {t(
              option === 'my_college'
                ? 'settings.privacy.whoCanSee.mine'
                : 'settings.privacy.whoCanSee.all',
            )}
          </label>
        ))
      }
      <p id={hint} className="v-field__hint">
        {t('settings.privacy.whoCanSee.hint')}
      </p>
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </fieldset>
  );
}
