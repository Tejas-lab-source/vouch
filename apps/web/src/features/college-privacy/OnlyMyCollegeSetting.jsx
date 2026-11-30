// @ts-check
import { useMyProfile, useUpdateProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton } from '@vouch/ui-web';
import { useId, useState } from 'react';

/** "Only my college" (Phase 15A, ADR 0029): off by default, both ways. Saved on change. */
export function OnlyMyCollegeSetting() {
  const profile = useMyProfile();
  const save = useUpdateProfile();
  const hint = useId();
  const [pending, setPending] = useState(/** @type {boolean | null} */ (null));
  if (!profile.data) return <Skeleton height={44} />;
  const checked = pending ?? profile.data.onlyMyCollege ?? false;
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
            save.mutate({ onlyMyCollege: next }, { onSettled: () => setPending(null) });
          }}
        />
        {t('settings.onlyMyCollege')}
      </label>
      <p id={hint} className="v-field__hint">
        {t('settings.onlyMyCollege.hint')}
      </p>
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </div>
  );
}
