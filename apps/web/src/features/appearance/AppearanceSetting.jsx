// @ts-check
import { t } from '@vouch/i18n';
import { useId, useState } from 'react';
import {
  getThemePreference,
  setThemePreference,
  THEME_PREFERENCES,
} from '../../shared/lib/theme.js';

/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const LABELS = new Map([
  ['system', 'settings.appearance.system'],
  ['light', 'settings.appearance.light'],
  ['dark', 'settings.appearance.dark'],
]);

/**
 * Phase 28 (D4): Appearance — System, Light or Dark. Saved on this device only; System follows
 * the device setting.
 */
export function AppearanceSetting() {
  const [value, setValue] = useState(getThemePreference);
  const name = useId();
  const hint = useId();
  return (
    <fieldset className="w-fieldset" aria-describedby={hint}>
      <legend className="v-field__label">{t('settings.appearance.theme')}</legend>
      {THEME_PREFERENCES.map((option) => (
        <label key={option} className="w-check">
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => {
              setThemePreference(option);
              setValue(option);
            }}
          />
          {t(/** @type {import('@vouch/i18n').MessageKey} */ (LABELS.get(option)))}
        </label>
      ))}
      <p id={hint} className="v-field__hint">
        {t('settings.appearance.hint')}
      </p>
    </fieldset>
  );
}
