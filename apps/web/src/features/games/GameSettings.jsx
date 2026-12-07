// @ts-check
import { useGameSettings, useGamesEnabled, useUpdateGameSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Card } from '@vouch/ui-web';

/**
 * Settings: "Flirty games" (off by default; both people must turn it on) and "Game suggestions".
 * Not shown while `chat.games.v1` is off.
 */
export function GameSettings() {
  const enabled = useGamesEnabled();
  const settings = useGameSettings();
  const update = useUpdateGameSettings();
  if (!enabled || !settings.data) return null;
  const data = settings.data;
  return (
    <Card as="section" aria-labelledby="s-games">
      <h2 id="s-games" className="w-subtitle">
        {t('games.settings.title')}
      </h2>
      <label className="w-toggle">
        <input
          type="checkbox"
          checked={data.flirty}
          disabled={update.isPending}
          onChange={(event) => update.mutate({ ...data, flirty: event.target.checked })}
        />{' '}
        {t('games.settings.flirty')}
        <span className="w-muted"> {t('games.settings.flirtyHint')}</span>
      </label>
      <label className="w-toggle">
        <input
          type="checkbox"
          checked={data.nudges}
          disabled={update.isPending}
          onChange={(event) => update.mutate({ ...data, nudges: event.target.checked })}
        />{' '}
        {t('games.settings.nudges')}
        <span className="w-muted"> {t('games.settings.nudgesHint')}</span>
      </label>
    </Card>
  );
}
