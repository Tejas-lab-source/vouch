// @ts-check
import { useMyCampus, useSetCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal, Toast } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Phase 26 (stage A): asks a student of a multi-campus college (JIIT: Sector 62 / Sector 128)
 * which campus they are at, once. Only while `college_hub.v1` is on and the server says the
 * campus is not set. "Not now" hides it until the next visit.
 */
export function CampusGate() {
  const campus = useMyCampus();
  const save = useSetCampus();
  const [later, setLater] = useState(false);
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const data = campus.data;
  if (!data?.needsCampus || later) return null;
  return (
    <Modal open onClose={() => setLater(true)} title={t('campus.picker.title')}>
      <p>{t('campus.picker.body', { college: data.college.shortName ?? data.college.name })}</p>
      <fieldset className="w-campus-picker">
        <legend className="v-visually-hidden">{t('campus.picker.title')}</legend>
        {data.campuses.map((c) => (
          <label key={c.id} className="w-check">
            <input
              type="radio"
              name="campus"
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
        <Button
          disabled={!choice}
          loading={save.isPending}
          onClick={() => choice && save.mutate({ campusId: choice })}
        >
          {t('campus.picker.save')}
        </Button>
        <Button variant="ghost" onClick={() => setLater(true)}>
          {t('campus.picker.later')}
        </Button>
      </div>
    </Modal>
  );
}
