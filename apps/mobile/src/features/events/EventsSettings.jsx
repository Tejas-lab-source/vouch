// @ts-check
import { useEventSettings, useEventsEnabled, useUpdateEventSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Card, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/** Settings row: hide event cards from my feed (Phase 23). Not shown while `events.v1` is off. */
export function EventsSettings() {
  const { space } = useTheme();
  const enabled = useEventsEnabled();
  const settings = useEventSettings({ enabled });
  const update = useUpdateEventSettings();
  if (!enabled || !settings.data) return null;
  const hidden = settings.data.hideFromFeed;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="label">{t('events.settings.row')}</Text>
        <Choice
          kind="checkbox"
          wide
          label={t('events.settings.hideFeed')}
          selected={hidden}
          onPress={() => update.mutate({ hideFromFeed: !hidden })}
        />
        <Text muted>{t('events.settings.hideFeedBody')}</Text>
      </View>
    </Card>
  );
}
