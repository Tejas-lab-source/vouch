// @ts-check
import {
  countdownText,
  RADAR_BANDS,
  radarErrorKind,
  radarViewState,
  useCountdown,
  useRadarEnabled,
  useRadarNearby,
  useRadarPing,
  useRadarSession,
  useRadarSessionActions,
  useRadarSettings,
  useServices,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, EmptyState, Skeleton, Toast } from '@vouch/ui-web';
import { useEffect, useMemo, useState } from 'react';
import { RadarList } from '../../features/radar/RadarList.jsx';
import { RadarOnboarding } from '../../features/radar/RadarOnboarding.jsx';
import { RadarPerson } from '../../widgets/radar/RadarPerson.jsx';
import { RadarScope } from '../../features/radar/RadarScope.jsx';
import {
  locationPermission,
  pageForeground,
  readBrowserPosition,
} from '../../shared/lib/position.js';

const LENGTHS = /** @type {const} */ ([30, 60, 90, 120]);
const MINUTES_KEY = 'radar.minutes';

/** The Radar tab (Phase 18). Not in the tab bar while `radar.v1` is off. */
export function RadarPage() {
  const enabled = useRadarEnabled();
  const { prefs } = useServices();
  const settings = useRadarSettings({ enabled });
  const ready =
    enabled &&
    settings.data?.consent === true &&
    Boolean(settings.data.visibility) &&
    settings.data.visibility !== 'nobody';
  const session = useRadarSession({ enabled: ready });
  const nearby = useRadarNearby({ enabled: ready && session.data?.state !== 'off' });
  const actions = useRadarSessionActions();
  const [permission, setPermission] = useState(
    /** @type {'unknown' | 'granted' | 'denied'} */ ('unknown'),
  );
  const [filter, setFilter] = useState(
    /** @type {'all' | 'very_close' | 'nearby' | 'around'} */ ('all'),
  );
  const [view, setView] = useState(/** @type {'radar' | 'list'} */ ('radar'));
  const [open, setOpen] = useState(/** @type {any} */ (null));
  const [waved, setWaved] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const [minutes, setMinutes] = useState(60);
  const [hiddenNote, setHiddenNote] = useState(false);

  useEffect(() => {
    void locationPermission().then(setPermission);
    void prefs?.get(MINUTES_KEY).then((value) => {
      const n = Number(value);
      if (LENGTHS.includes(/** @type {any} */ (n))) setMinutes(n);
    });
  }, [prefs]);

  const sessionOn = session.data?.state === 'visible' || session.data?.state === 'hidden';
  const ping = useRadarPing({
    active: ready && sessionOn,
    readPosition: readBrowserPosition,
    foreground: pageForeground,
  });
  const left = useCountdown(session.data?.endsAt);

  const errors = [
    settings.error ? radarErrorKind(settings.error) : null,
    session.error ? radarErrorKind(session.error) : null,
    nearby.error ? radarErrorKind(nearby.error) : null,
    actions.start.error ? radarErrorKind(actions.start.error) : null,
    ping.error,
  ];
  const state = radarViewState({
    enabled,
    settings: settings.data,
    session: session.data,
    nearby: nearby.data,
    errors,
    permission,
    loading: settings.isLoading || (ready && session.isLoading),
  });
  const cards = useMemo(
    () =>
      (nearby.data?.cards ?? []).filter(
        (/** @type {any} */ c) => filter === 'all' || c.band === filter,
      ),
    [nearby.data, filter],
  );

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
          defaultMinutes={settings.data?.sessionMinutesDefault ?? 60}
          minutes={minutes}
          initialVisibility={null}
          permissionDenied={state === 'permission'}
        />
      </div>
    );
  }

  const start = (
    <Card as="section" aria-labelledby="radar-start">
      <h1 id="radar-start" className="w-title">
        {t('radar.title')}
      </h1>
      <p className="w-muted">{t('radar.state.offBody')}</p>
      <label className="v-field__label" htmlFor="radar-length">
        {t('radar.start.length')}
      </label>
      <select
        id="radar-length"
        className="v-input"
        value={minutes}
        onChange={(e) => {
          const n = Number(e.target.value);
          setMinutes(n);
          void prefs?.set(MINUTES_KEY, String(n));
        }}
      >
        {LENGTHS.filter((n) => n <= (settings.data?.sessionMinutesMax ?? 120)).map((n) => (
          <option key={n} value={n}>
            {t('radar.start.minutes', { minutes: n })}
          </option>
        ))}
      </select>
      <Button
        block
        loading={actions.start.isPending}
        onClick={() => {
          setHiddenNote(false);
          actions.start.mutate(minutes);
        }}
      >
        {t('radar.start')}
      </Button>
    </Card>
  );

  if (state === 'off') {
    return (
      <div className="w-page w-page--narrow w-stack">
        {hiddenNote ? <Toast message={t('radar.hideNow.done')} tone="success" /> : null}
        {start}
      </div>
    );
  }

  return (
    <div className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('radar.title')}</h1>
      <div className="w-row" role="group" aria-label={t('radar.countdown.label')}>
        <p role="timer" aria-live="off">
          {t('radar.countdown', { time: countdownText(left) })}
        </p>
        <Button variant="secondary" onClick={() => actions.stop.mutate()}>
          {t('radar.stop')}
        </Button>
        <Button
          variant="danger"
          loading={actions.stop.isPending}
          onClick={() => actions.stop.mutate(undefined, { onSuccess: () => setHiddenNote(true) })}
        >
          {t('radar.hideNow')}
        </Button>
      </div>

      {state === 'accuracy' ? <p role="alert">{t('radar.accuracy.low')}</p> : null}
      {state === 'offline' ? <p role="status">{t('radar.state.offline')}</p> : null}
      {state === 'error' ? (
        <EmptyState
          title={t('radar.state.error')}
          action={
            <Button
              onClick={() => {
                ping.clearError();
                void nearby.refetch();
              }}
            >
              {t('radar.state.retry')}
            </Button>
          }
        />
      ) : null}
      {state === 'hidden' ? (
        <EmptyState title={t('radar.state.hidden')} body={t('radar.state.hiddenBody')} />
      ) : null}
      {state === 'empty' ? (
        <EmptyState title={t('radar.state.empty')} body={t('radar.state.emptyBody')} />
      ) : null}

      {state === 'ready' || state === 'empty' ? (
        <>
          <div className="w-chips" role="group" aria-label={t('radar.filter.label')}>
            {[['all', 'radar.band.all'], ...RADAR_BANDS.map((b) => [b.band, b.labelKey])].map(
              ([value, key]) => (
                <button
                  key={value}
                  type="button"
                  className="v-chip w-chip-toggle"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(/** @type {any} */ (value))}
                >
                  {t(/** @type {any} */ (key))}
                </button>
              ),
            )}
            <button
              type="button"
              className="v-chip w-chip-toggle"
              aria-pressed={view === 'list'}
              onClick={() => setView(view === 'list' ? 'radar' : 'list')}
            >
              {view === 'list' ? t('radar.view.radar') : t('radar.view.list')}
            </button>
          </div>
          {view === 'radar' ? <RadarScope cards={cards} onOpen={setOpen} /> : null}
          {/* The list is always in the page for screen readers; shown on request for everyone else. */}
          <div className={view === 'list' ? undefined : 'w-visually-hidden'}>
            <RadarList cards={cards} onOpen={setOpen} />
          </div>
        </>
      ) : null}

      <RadarPerson
        item={open}
        waved={waved}
        onWaved={(id) => setWaved(new Set([...waved, id]))}
        onClose={() => setOpen(null)}
        onGone={() => {
          setOpen(null);
          void nearby.refetch();
        }}
      />
    </div>
  );
}
