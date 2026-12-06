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
import { Button, Card, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { readDevicePosition } from '../../shared/lib/position.js';
import { Choice } from '../../shared/ui/Choice.jsx';

/** Settings → Radar: who sees me, private places, withdraw consent (only while `radar.v1` is on). */
export function RadarSettings() {
  const { space } = useTheme();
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
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('radar.settings.title')}</Text>
        <Text variant="label">{t('radar.settings.visibility')}</Text>
        {
          /** @type {const} */ ([
            ['matches_only', 'radar.visibility.matches'],
            ['all_students', 'radar.visibility.all'],
            ['nobody', 'radar.visibility.nobody'],
          ]).map(([value, key]) => (
            <Choice
              key={value}
              wide
              label={t(key)}
              selected={data.visibility === value}
              onPress={() =>
                update.mutate(value, { onSuccess: () => setNote(t('radar.settings.saved')) })
              }
            />
          ))
        }
        {data.consent ? (
          <>
            <Text variant="label">{t('radar.settings.zones')}</Text>
            <Text muted>{t('radar.settings.zonesHint')}</Text>
            {data.zonesNeedRefresh ? <Text>{t('radar.settings.zoneRefresh')}</Text> : null}
            {(zones.data?.items.length ?? 0) === 0 ? (
              <Text muted>{t('radar.settings.zoneNone')}</Text>
            ) : (
              zones.data?.items.map(
                (/** @type {{ zoneId: string }} */ zone, /** @type {number} */ i) => (
                  <View
                    key={zone.zoneId}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text>{t('radar.settings.zoneN', { n: i + 1 })}</Text>
                    <Button
                      compact
                      variant="ghost"
                      title={t('radar.settings.zoneDelete')}
                      onPress={() => removeZone.mutate(zone.zoneId)}
                    />
                  </View>
                ),
              )
            )}
            <Button
              block
              variant="secondary"
              disabled={data.privateZones >= data.privateZonesMax}
              title={t('radar.settings.zoneAdd')}
              onPress={() =>
                void addZone(readDevicePosition).then(
                  () => setNote(t('radar.zone.done')),
                  () => setNote(t('radar.permission.unavailable')),
                )
              }
            />
            {data.privateZones >= data.privateZonesMax ? (
              <Text muted>{t('radar.settings.zoneMax')}</Text>
            ) : null}
            <Button
              block
              variant="danger"
              title={t('radar.settings.withdraw')}
              onPress={() => setConfirm(true)}
            />
          </>
        ) : null}
        {note ? <Text accessibilityRole="alert">{note}</Text> : null}
      </View>
      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('radar.settings.withdrawTitle')}
      >
        <Text>{t('radar.settings.withdrawBody')}</Text>
        <Button
          block
          variant="danger"
          loading={withdraw.isPending}
          title={t('radar.settings.withdrawConfirm')}
          onPress={() =>
            withdraw.mutate(undefined, {
              onSuccess: () => {
                setConfirm(false);
                setNote(t('radar.settings.withdrawDone'));
              },
            })
          }
        />
      </Sheet>
    </Card>
  );
}
