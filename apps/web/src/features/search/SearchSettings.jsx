// @ts-check
import { useSearchEnabled, useSearchSettings, useUpdateSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Icon, ShieldCheck } from '@vouch/ui-web';
import { DiscoverabilityChoice } from './DiscoverabilityChoice.jsx';

/**
 * Settings → Privacy: "Who can find me in Search", plus the one-time prompt for people who have
 * not chosen yet (Phase 21). Not shown while `search.v1` is off.
 */
export function SearchSettings() {
  const enabled = useSearchEnabled();
  const settings = useSearchSettings({ enabled });
  const snooze = useUpdateSearchSettings();
  if (!enabled || !settings.data || settings.data.enabled === false) return null;
  const data = settings.data;
  return (
    <Card as="section" aria-labelledby="s-search">
      <h2 id="s-search" className="w-subtitle w-subtitle--icon">
        <Icon icon={ShieldCheck} />
        {t('search.discover.title')}
      </h2>
      {data.promptDue ? (
        <div role="note" className="w-stack">
          <p>
            <strong>{t('search.prompt.title')}</strong>
          </p>
          <p className="w-muted">{t('search.prompt.body')}</p>
          <Button
            variant="ghost"
            loading={snooze.isPending}
            onClick={() => snooze.mutate({ snoozePrompt: true })}
          >
            {t('search.prompt.later')}
          </Button>
        </div>
      ) : null}
      <DiscoverabilityChoice value={data.discoverability} name="settings-search" />
    </Card>
  );
}
