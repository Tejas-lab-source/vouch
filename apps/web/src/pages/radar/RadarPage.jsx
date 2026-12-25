// @ts-check
import {
  presenceLeft,
  radarDeck,
  radarErrorKind,
  radarHomeState,
  radarSearchState,
  useCountdown,
  useRadarEnabled,
  useRadarMap,
  useRadarPing,
  useRadarPresence,
  useRadarPresenceActions,
  useRadarSearch,
  useRadarSettings,
  useRadarSwipe,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, EmptyState, Skeleton, Toast } from '@vouch/ui-web';
import { useEffect, useMemo, useState } from 'react';
import { RadarOnboarding } from '../../features/radar/RadarOnboarding.jsx';
import {
  locationPermission,
  pageForeground,
  readBrowserPosition,
} from '../../shared/lib/position.js';
import { CampusMap } from '../../widgets/radar/CampusMap.jsx';
import { useShowMatch } from '../../features/match-moment/MatchMoment.jsx';
import { RadarSwipeCard } from '../../widgets/radar/RadarSwipeCard.jsx';

/**
 * The Radar tab, Radar 2.0 (Phase 29, ADRs 0132 to 0137): Radar ON/OFF, Start Searching with
 * Like and Pass cards, and the campus activity map. On the web, positions are sent only while
 * this tab is open and visible (D10); presence then lapses on the server after its TTL. Not in
 * the tab bar while `radar.v1` is off.
 */
export function RadarPage() {
  const enabled = useRadarEnabled();
  const settings = useRadarSettings({ enabled });
  const ready =
    enabled &&
    settings.data?.consent === true &&
    Boolean(settings.data.visibility) &&
    settings.data.visibility !== 'nobody';
  const presence = useRadarPresence({ enabled: ready });
  const actions = useRadarPresenceActions();
  const isOn = presence.data?.on === true;
  const map = useRadarMap({ enabled: ready });
  const search = useRadarSearch();
  const swipe = useRadarSwipe();
  const [permission, setPermission] = useState(
    /** @type {'unknown' | 'granted' | 'denied'} */ ('unknown'),
  );
  const [answered, setAnswered] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const [failed, setFailed] = useState(false);
  // A match opens the app's match moment (shown once, also for the `match.new` event).
  const showMatch = useShowMatch();
  const [offNote, setOffNote] = useState(false);

  useEffect(() => {
    void locationPermission().then(setPermission);
  }, []);

  const ping = useRadarPing({
    active: ready && isOn,
    readPosition: readBrowserPosition,
    foreground: pageForeground,
  });
  const left = presenceLeft(useCountdown(presence.data?.enabledUntil));
  const searchKind = search.error ? radarErrorKind(search.error) : null;
  // The map refuses a restricted account even while Radar is off: say so on opening the page.
  const mapKind = map.error ? radarErrorKind(map.error) : null;
  const state = radarHomeState({
    enabled,
    settings: settings.data,
    presence: presence.data,
    errors: [
      settings.error ? radarErrorKind(settings.error) : null,
      presence.error ? radarErrorKind(presence.error) : null,
      actions.on.error ? radarErrorKind(actions.on.error) : null,
      searchKind === 'restricted' || searchKind === 'disabled' ? searchKind : null,
      mapKind === 'restricted' || mapKind === 'disabled' ? mapKind : null,
      ping.error,
    ],
    permission,
    loading: settings.isLoading || (ready && presence.isLoading),
  });
  const deck = useMemo(
    () => radarDeck(/** @type {any[]} */ (search.data?.cards ?? []), answered),
    [search.data, answered],
  );
  const shown = radarSearchState(search);

  if (state === 'disabled') return <EmptyState title={t('radar.state.disabled')} />;
  if (state === 'loading') return <Skeleton height={240} />;
  if (state === 'restricted') {
    return (
      <div className="w-page w-page--narrow w-stack">
        <EmptyState
          title={t('radar.state.restricted')}
          body={t('radar.state.restrictedBody')}
          action={
            <a className="v-button v-button--secondary" href="/safety/help">
              {t('radar.state.restrictedContact')}
            </a>
          }
        />
      </div>
    );
  }
  if (state === 'consent' || state === 'visibility' || state === 'permission') {
    return (
      <div className="w-page w-page--narrow w-stack">
        <RadarOnboarding
          key={state}
          consentVersion={settings.data?.consentVersion ?? ''}
          initialVisibility={null}
          permissionDenied={state === 'permission'}
        />
      </div>
    );
  }

  /** @param {'like' | 'pass'} direction */
  const answer = (direction) => {
    const top = deck.at(0);
    if (!top) return;
    setFailed(false);
    swipe.mutate(
      { targetId: top.card.userId, direction },
      {
        onSuccess: (result) => {
          setAnswered(new Set([...answered, top.card.userId]));
          if (result.matched && result.matchId) {
            showMatch({ matchId: result.matchId, conversationId: result.matchId, user: top.card });
          }
        },
        onError: () => setFailed(true),
      },
    );
  };
  const status = new Map(
    Object.entries({
      off: t('radar.home.offBody'),
      waiting: t('radar.home.waitingBody'),
      on: t('radar.home.visible'),
      hidden: t('radar.state.hiddenBody'),
    }),
  );

  return (
    <div className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('radar.title')}</h1>
      {offNote ? <Toast message={t('radar.home.turnedOff')} tone="success" /> : null}

      <Card as="section" aria-labelledby="radar-status">
        <div className="w-stack">
          <div className="w-row">
            <h2 id="radar-status" className="w-subtitle">
              {isOn ? t('radar.home.on') : t('radar.home.off')}
            </h2>
            <label className="w-check">
              <input
                type="checkbox"
                role="switch"
                checked={isOn}
                disabled={actions.on.isPending || actions.off.isPending}
                onChange={(e) => {
                  setOffNote(false);
                  if (e.target.checked) actions.on.mutate();
                  else {
                    actions.off.mutate(undefined, {
                      onSuccess: () => {
                        search.reset();
                        setAnswered(new Set());
                        setOffNote(true);
                      },
                    });
                  }
                }}
              />
              {t('radar.home.status')}
            </label>
          </div>
          {state === 'waiting' ? <p role="status">{t('radar.home.waiting')}</p> : null}
          {state === 'hidden' ? <p role="status">{t('radar.state.hidden')}</p> : null}
          {state === 'accuracy' ? <p role="alert">{t('radar.accuracy.low')}</p> : null}
          {state === 'offline' ? <p role="status">{t('radar.state.offline')}</p> : null}
          {state === 'error' ? (
            <div className="w-row">
              <p role="alert">{t('radar.state.error')}</p>
              <Button
                variant="secondary"
                onClick={() => {
                  ping.clearError();
                  void presence.refetch();
                }}
              >
                {t('radar.state.retry')}
              </Button>
            </div>
          ) : null}
          <p className="w-muted">{status.get(state) ?? ''}</p>
          <p className="w-muted">{t('radar.home.webTab')}</p>
          {isOn ? (
            <div className="w-row">
              <p role="timer" aria-live="off">
                {t('radar.home.offIn', left)}
              </p>
              <Button
                variant="secondary"
                loading={actions.on.isPending}
                onClick={() => actions.on.mutate()}
              >
                {t('radar.home.renew')}
              </Button>
            </div>
          ) : null}
        </div>
      </Card>

      <Card as="section" aria-labelledby="radar-search">
        <div className="w-stack">
          <h2 id="radar-search" className="w-subtitle">
            {t('radar.search.title')}
          </h2>
          <p className="w-muted">{t('radar.search.hint')}</p>
          {!isOn ? <p>{t('radar.search.needOn')}</p> : null}
          {shown === 'waiting' ? <p role="status">{t('radar.search.waiting')}</p> : null}
          {shown === 'hidden' ? (
            <EmptyState title={t('radar.state.hidden')} body={t('radar.state.hiddenBody')} />
          ) : null}
          {shown === 'empty' ? (
            <EmptyState title={t('radar.search.empty')} body={t('radar.search.emptyBody')} />
          ) : null}
          {searchKind && searchKind !== 'restricted' && searchKind !== 'disabled' ? (
            <p role="alert">
              {searchKind === 'inactive' ? t('radar.search.needOn') : t('radar.state.error')}
            </p>
          ) : null}
          {shown === 'results' && deck.length > 0 ? (
            <RadarSwipeCard
              key={deck[0]?.card.userId}
              item={/** @type {any} */ (deck[0])}
              busy={swipe.isPending}
              failed={failed}
              onAnswer={answer}
              onGone={() => {
                const top = deck.at(0);
                if (top) setAnswered(new Set([...answered, top.card.userId]));
              }}
            />
          ) : null}
          {shown === 'results' && deck.length === 0 ? (
            <p className="w-muted">{t('radar.search.done')}</p>
          ) : null}
          <Button
            block
            variant={shown === 'results' && deck.length > 0 ? 'secondary' : 'primary'}
            disabled={!isOn}
            loading={search.isPending}
            onClick={() => {
              setAnswered(new Set());
              setFailed(false);
              search.mutate();
            }}
          >
            {shown === 'idle' ? t('radar.search.start') : t('radar.search.again')}
          </Button>
        </div>
      </Card>

      <Card as="section" aria-labelledby="radar-map">
        <div className="w-stack">
          <h2 id="radar-map" className="w-subtitle">
            {t('radar.map.title')}
          </h2>
          <p className="w-muted">{t('radar.map.hint')}</p>
          {map.isLoading ? <Skeleton height={160} /> : null}
          {map.isError ? <p>{t('radar.state.error')}</p> : null}
          {map.data ? <CampusMap areas={map.data.areas} /> : null}
        </div>
      </Card>
    </div>
  );
}
