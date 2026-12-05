// @ts-check
import {
  usePersonalisation,
  useResetRecommendations,
  useUpdatePersonalisation,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Skeleton } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * "Personalise my deck" and "Reset my recommendations" (Phase 17, ADR 0060). The switch saves as
 * soon as it changes; the reset asks once, because it cannot be undone.
 */
export function PersonalisationSettings() {
  const settings = usePersonalisation();
  const save = useUpdatePersonalisation();
  const reset = useResetRecommendations();
  const hint = useId();
  const [pending, setPending] = useState(/** @type {boolean | null} */ (null));
  const [asking, setAsking] = useState(false);
  if (!settings.data) return <Skeleton height={44} />;
  const checked = pending ?? settings.data.personalise;
  return (
    <div>
      <label className="w-check">
        <input
          type="checkbox"
          checked={checked}
          aria-describedby={hint}
          onChange={(e) => {
            const next = e.target.checked;
            setPending(next);
            save.mutate({ personalise: next }, { onSettled: () => setPending(null) });
          }}
        />
        {t('settings.personalise')}
      </label>
      <p id={hint} className="v-field__hint">
        {t('settings.personalise.hint')}
      </p>
      {asking ? (
        <div className="w-row" role="group" aria-label={t('settings.personalise.reset')}>
          <Button
            variant="secondary"
            loading={reset.isPending}
            onClick={() => reset.mutate(undefined, { onSettled: () => setAsking(false) })}
          >
            {t('settings.personalise.resetConfirm')}
          </Button>
          <Button variant="secondary" onClick={() => setAsking(false)}>
            {t('settings.personalise.resetCancel')}
          </Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setAsking(true)}>
          {t('settings.personalise.reset')}
        </Button>
      )}
      <p className="v-field__hint">{t('settings.personalise.resetHint')}</p>
      {reset.isSuccess ? <p role="status">{t('settings.personalise.resetDone')}</p> : null}
      {save.isError || reset.isError ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </div>
  );
}
