// @ts-check
import {
  useCreatePrivateZone,
  useDeletePrivateZone,
  usePrivateZones,
  useRadarConsent,
  useRadarEnabled,
  useRadarSettings,
  useUpdateRadarSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Icon, Modal, ShieldCheck, Toast } from '@vouch/ui-web';
import { useState } from 'react';
import { readBrowserPosition } from '../../shared/lib/position.js';

/** Settings → Radar: who sees me, private places, withdraw consent (Phase 18; only with `radar.v1`). */
export function RadarSettings() {
  const enabled = useRadarEnabled();
  const settings = useRadarSettings({ enabled });
  const zones = usePrivateZones({ enabled: enabled && settings.data?.consent === true });
  const update = useUpdateRadarSettings();
  const addZone = useCreatePrivateZone();
  const removeZone = useDeletePrivateZone();
  const { withdraw } = useRadarConsent();
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  if (!enabled || !settings.data) return null;
  const data = settings.data;
  return (
    <Card as="section" aria-labelledby="s-radar">
      <h2 id="s-radar" className="w-subtitle w-subtitle--icon">
        <Icon icon={ShieldCheck} />
        {t('radar.settings.title')}
      </h2>
      <fieldset className="w-fieldset">
        <legend className="v-field__label">{t('radar.settings.visibility')}</legend>
        {
          /** @type {const} */ ([
            ['matches_only', 'radar.visibility.matches'],
            ['all_students', 'radar.visibility.all'],
            ['nobody', 'radar.visibility.nobody'],
          ]).map(([value, key]) => (
            <label key={value} className="w-check">
              <input
                type="radio"
                name="radar-settings-visibility"
                checked={data.visibility === value}
                onChange={() =>
                  update.mutate(value, { onSuccess: () => setNote(t('radar.settings.saved')) })
                }
              />
              {t(key)}
            </label>
          ))
        }
      </fieldset>
      {data.consent ? (
        <>
          <h3 className="v-field__label">{t('radar.settings.zones')}</h3>
          <p className="w-muted">{t('radar.settings.zonesHint')}</p>
          {data.zonesNeedRefresh ? <p role="note">{t('radar.settings.zoneRefresh')}</p> : null}
          {(zones.data?.items.length ?? 0) === 0 ? (
            <p className="w-muted">{t('radar.settings.zoneNone')}</p>
          ) : (
            <ul className="w-list">
              {zones.data?.items.map(
                (/** @type {{ zoneId: string }} */ zone, /** @type {number} */ i) => (
                  <li key={zone.zoneId} className="w-list__row">
                    <span>{t('radar.settings.zoneN', { n: i + 1 })}</span>
                    <Button variant="ghost" onClick={() => removeZone.mutate(zone.zoneId)}>
                      {t('radar.settings.zoneDelete')}
                    </Button>
                  </li>
                ),
              )}
            </ul>
          )}
          <Button
            variant="secondary"
            disabled={data.privateZones >= data.privateZonesMax}
            loading={false}
            onClick={() =>
              void addZone(readBrowserPosition).then(
                () => setNote(t('radar.zone.done')),
                () => setNote(t('radar.permission.unavailable')),
              )
            }
          >
            {t('radar.settings.zoneAdd')}
          </Button>
          {data.privateZones >= data.privateZonesMax ? (
            <p className="w-muted">{t('radar.settings.zoneMax')}</p>
          ) : null}
          <Button variant="danger" onClick={() => setConfirm(true)}>
            {t('radar.settings.withdraw')}
          </Button>
        </>
      ) : null}
      {note ? <p role="status">{note}</p> : null}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('radar.settings.withdrawTitle')}
      >
        <p>{t('radar.settings.withdrawBody')}</p>
        <Button
          variant="danger"
          block
          loading={withdraw.isPending}
          onClick={() =>
            withdraw.mutate(undefined, {
              onSuccess: () => {
                setConfirm(false);
                setNote(t('radar.settings.withdrawDone'));
              },
            })
          }
        >
          {t('radar.settings.withdrawConfirm')}
        </Button>
        {withdraw.isError ? <Toast tone="error" message={t('radar.state.error')} /> : null}
      </Modal>
    </Card>
  );
}
