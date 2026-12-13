// @ts-check
import { useSetCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Toast } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * Phase 26: the campus choice (radio list + Save). Used by the once-only modal and by every
 * College Hub tab while the campus is not set.
 * @param {{ context: import('@vouch/features-core').CampusContext, children?: import('react').ReactNode }} props
 */
export function CampusPicker({ context, children }) {
  const save = useSetCampus();
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const name = useId();
  return (
    <form
      className="w-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (choice) save.mutate({ campusId: choice });
      }}
    >
      <fieldset className="w-campus-picker">
        <legend className="v-visually-hidden">{t('campus.picker.title')}</legend>
        {context.campuses.map((c) => (
          <label key={c.id} className="w-check">
            <input
              type="radio"
              name={name}
              value={c.id}
              checked={choice === c.id}
              onChange={() => setChoice(c.id)}
            />
            {c.name}
          </label>
        ))}
      </fieldset>
      {save.isError ? <Toast message={t('common.error')} tone="error" /> : null}
      <div className="w-row">
        <Button type="submit" disabled={!choice} loading={save.isPending}>
          {t('campus.picker.save')}
        </Button>
        {children}
      </div>
    </form>
  );
}
