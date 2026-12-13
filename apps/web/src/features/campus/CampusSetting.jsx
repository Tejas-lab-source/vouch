// @ts-check
import {
  useCancelCampusChange,
  useCollegeHubEnabled,
  useMyCampus,
  useRequestCampusChange,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, Skeleton } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * Phase 26 (stage A): my campus in Settings, and "Change campus": a request an admin approves.
 * Shown only for colleges with more than one campus, while `college_hub.v1` is on.
 */
export function CampusSetting() {
  const on = useCollegeHubEnabled();
  const campus = useMyCampus();
  const request = useRequestCampusChange();
  const cancel = useCancelCampusChange();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const [reason, setReason] = useState('');
  const titleId = useId();
  if (!on) return null;
  if (campus.isPending) return <Skeleton height={44} />;
  const data = campus.data;
  if (!data || data.campuses.length < 2) return null;
  const others = data.campuses.filter((c) => c.id !== data.campus?.id);
  const error = request.isError || cancel.isError;
  return (
    <div aria-labelledby={titleId} role="group">
      <p id={titleId}>
        {t('campus.current')}: <strong>{data.label}</strong>
      </p>
      {data.pendingRequest ? (
        <div className="w-row">
          <p>{t('campus.change.pending', { campus: data.pendingRequest.toCampus.name })}</p>
          <Button variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('campus.change.cancel')}
          </Button>
        </div>
      ) : data.campus && !open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t('campus.change.title')}
        </Button>
      ) : data.campus ? (
        <form
          className="w-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!choice) return;
            request.mutate(
              { campusId: choice, reason: reason.trim() },
              { onSuccess: () => setOpen(false) },
            );
          }}
        >
          <p className="v-field__hint">{t('campus.change.body')}</p>
          <fieldset className="w-campus-picker">
            <legend className="v-visually-hidden">{t('campus.change.title')}</legend>
            {others.map((c) => (
              <label key={c.id} className="w-check">
                <input
                  type="radio"
                  name="campus-change"
                  value={c.id}
                  checked={choice === c.id}
                  onChange={() => setChoice(c.id)}
                />
                {c.name}
              </label>
            ))}
          </fieldset>
          <Input
            label={t('campus.change.reason')}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button type="submit" disabled={!choice} loading={request.isPending}>
            {t('campus.change.send')}
          </Button>
        </form>
      ) : null}
      {error ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </div>
  );
}
