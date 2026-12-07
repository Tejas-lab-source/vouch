// @ts-check
import { useSearchEnabled, useSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton } from '@vouch/ui-web';
import { useEffect } from 'react';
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
    <div>
      <h2 className="w-subtitle">{t('onboarding.search.title')}</h2>
      <DiscoverabilityChoice value={settings.data.discoverability} name="onboarding-search" />
    </div>
  );
}
