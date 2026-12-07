// @ts-check
import {
  useGossipConsent,
  useGossipEnabled,
  useGossipSettings,
  useUpdateGossipSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/** Settings → Gossip: hide it from my feed, withdraw consent (only with `gossip.v1`). */
export function GossipSettings() {
  const { space } = useTheme();
  const enabled = useGossipEnabled();
  const settings = useGossipSettings({ enabled });
  const update = useUpdateGossipSettings();
  const { withdraw } = useGossipConsent();
  const [confirm, setConfirm] = useState(false);
  if (!enabled || !settings.data) return null;
  const data = settings.data;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('gossip.settings.title')}</Text>
        <Choice
          kind="checkbox"
          wide
          label={t('gossip.settings.hideFeed')}
          selected={data.hideFromFeed}
          onPress={() => update.mutate(!data.hideFromFeed)}
        />
        {data.consent ? (
          <Button
            block
            variant="danger"
            title={t('gossip.settings.withdraw')}
            onPress={() => setConfirm(true)}
          />
        ) : null}
      </View>
      <Sheet open={confirm} onClose={() => setConfirm(false)} title={t('gossip.settings.withdraw')}>
        <Text>{t('gossip.settings.withdrawBody')}</Text>
        <Button
          block
          variant="danger"
          loading={withdraw.isPending}
          title={t('gossip.settings.withdrawConfirm')}
          onPress={() => withdraw.mutate(undefined, { onSuccess: () => setConfirm(false) })}
        />
      </Sheet>
    </Card>
  );
}
