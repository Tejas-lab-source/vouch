// @ts-check
import { useSearchEnabled, useSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton, Text } from '@vouch/ui-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import { DiscoverabilityChoice } from './DiscoverabilityChoice.jsx';

/**
 * The required discoverability choice on the last onboarding screen, only while `search.v1` is on.
 * Nothing is preselected. `onState` reports whether a choice exists, so the screen can keep its
 * finish button disabled until then.
 * @param {{ onState?: (chosen: boolean) => void }} props
 */
export function OnboardingSearchChoice({ onState }) {
  const enabled = useSearchEnabled();
  const settings = useSearchSettings({ enabled });
  const chosen =
    !enabled || !settings.data || settings.data.enabled === false
      ? settings.isError || !enabled
      : settings.data.discoverability !== null;
  useEffect(() => {
    onState?.(chosen);
  }, [chosen, onState]);
  if (!enabled) return null;
  if (!settings.data) return settings.isError ? null : <Skeleton height={120} />;
  if (settings.data.enabled === false) return null;
  return (
    <View>
      <Text variant="h2">{t('onboarding.search.title')}</Text>
      <DiscoverabilityChoice value={settings.data.discoverability} />
    </View>
  );
}
