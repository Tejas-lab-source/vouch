// @ts-check
import { DISCOVERABILITY_OPTIONS, useUpdateSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/**
 * Who can find me in Search (Phase 21, ADR 0088). Nothing is preselected: `value` is null until
 * the person chooses, and each choice is saved at once. `crossCollegeAvailable` only changes a
 * note (the choice is stored either way).
 * @param {{ value: 'nobody' | 'my_college' | 'all_colleges' | null, name: string, onSaved?: () => void }} props
 */
export function DiscoverabilityChoice({ value, name, onSaved }) {
  const save = useUpdateSearchSettings();
  return (
    <fieldset className="w-fieldset" aria-describedby={`${name}-note`}>
      <legend className="v-field__label">{t('search.discover.title')}</legend>
      <p id={`${name}-note`} className="w-muted">
        {t('search.discover.intro')}
      </p>
      {DISCOVERABILITY_OPTIONS.map((option) => (
        <label key={option.value} className="w-check">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={save.isPending}
            onChange={() =>
              save.mutate({ discoverability: option.value }, { onSuccess: () => onSaved?.() })
            }
          />
          <span>
            {t(option.labelKey)}
            <span className="v-field__hint">{t(option.bodyKey)}</span>
          </span>
        </label>
      ))}
      <p className="w-muted">{t('search.discover.note')}</p>
      {value === null ? <p role="status">{t('search.discover.choose')}</p> : null}
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('search.discover.error')}
        </p>
      ) : null}
    </fieldset>
  );
}
