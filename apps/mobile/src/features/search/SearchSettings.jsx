// @ts-check
import { useSearchEnabled, useSearchSettings, useUpdateSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';
import { DiscoverabilityChoice } from './DiscoverabilityChoice.jsx';

/** Settings → Privacy: "Who can find me in Search" and the one-time prompt (only with `search.v1`). */
export function SearchSettings() {
  const { space } = useTheme();
  const enabled = useSearchEnabled();
  const settings = useSearchSettings({ enabled });
  const snooze = useUpdateSearchSettings();
  if (!enabled || !settings.data || settings.data.enabled === false) return null;
  const data = settings.data;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        {data.promptDue ? (
          <View accessibilityRole="summary" style={{ gap: space[1] }}>
            <Text variant="label">{t('search.prompt.title')}</Text>
            <Text muted>{t('search.prompt.body')}</Text>
            <Button
              variant="ghost"
              title={t('search.prompt.later')}
              loading={snooze.isPending}
              onPress={() => snooze.mutate({ snoozePrompt: true })}
            />
          </View>
        ) : null}
        <DiscoverabilityChoice value={data.discoverability} />
      </View>
    </Card>
  );
}
