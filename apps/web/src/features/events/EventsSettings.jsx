// @ts-check
import { useEventSettings, useEventsEnabled, useUpdateEventSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Card } from '@vouch/ui-web';
import { TrustedContact } from './TrustedContact.jsx';

/**
 * Settings row (Phase 23): hide event cards from my feed, and the optional trusted contact. Not
 * shown while `events.v1` is off.
 */
export function EventsSettings() {
  const enabled = useEventsEnabled();
  const settings = useEventSettings({ enabled });
  const update = useUpdateEventSettings();
  if (!enabled || !settings.data) return null;
  return (
    <Card as="section" aria-labelledby="s-events">
      <h2 id="s-events" className="w-subtitle">
        {t('events.settings.row')}
      </h2>
      <label className="w-row">
        <input
          type="checkbox"
          checked={settings.data.hideFromFeed}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ hideFromFeed: e.target.checked })}
        />
        {t('events.settings.hideFeed')}
      </label>
      <p className="w-muted">{t('events.settings.hideFeedBody')}</p>
      <TrustedContact value={settings.data.trustedContact} />
    </Card>
  );
}
