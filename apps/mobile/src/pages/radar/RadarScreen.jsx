// @ts-check
import {
  countdownText,
  RADAR_BANDS,
  radarErrorKind,
  radarViewState,
  useCountdown,
  useConfig,
  useRadarEnabled,
  useRadarNearby,
  useRadarPing,
  useRadarSession,
  useRadarSessionActions,
  useRadarSettings,
  useServices,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, useWindowDimensions, View } from 'react-native';
import { RadarOnboarding } from '../../features/radar/RadarOnboarding.jsx';
import { useRadarBackground } from '../../features/radar/useRadarBackground.js';
import {
  appStateForeground,
  locationPermission,
  readDevicePosition,
} from '../../shared/lib/position.js';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { RadarList } from '../../widgets/radar/RadarList.jsx';
import { RadarPerson } from '../../widgets/radar/RadarPerson.jsx';
import { RadarScope } from '../../widgets/radar/RadarScope.jsx';

const LENGTHS = [30, 60, 90, 120];
const MINUTES_KEY = 'radar.minutes';

/** The Radar tab (Phase 18): not in the tab bar while `radar.v1` is off. */
export function RadarScreen() {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const enabled = useRadarEnabled();
  const supportEmail = useConfig().data?.supportEmail;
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
  const [filter, setFilter] = useState('all');
  const [view, setView] = useState(/** @type {'radar' | 'list'} */ ('radar'));
  const [open, setOpen] = useState(/** @type {any} */ (null));
  const [waved, setWaved] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const [minutes, setMinutes] = useState(60);

  useEffect(() => {
    void locationPermission().then(setPermission);
    void prefs?.get(MINUTES_KEY).then((value) => {
      const n = Number(value);
      if (LENGTHS.includes(n)) setMinutes(n);
    });
  }, [prefs]);

  const sessionOn = session.data?.state === 'visible' || session.data?.state === 'hidden';
  const ping = useRadarPing({
    active: ready && sessionOn,
    readPosition: readDevicePosition,
    foreground: appStateForeground,
  });
  // Phase 29: the phone keeps sending while closed only when "always" location is allowed.
  const background = useRadarBackground(session.data ? sessionOn : undefined);
  const left = useCountdown(session.data?.endsAt);
  const state = radarViewState({
    enabled,
    settings: settings.data,
    session: session.data,
    nearby: nearby.data,
    errors: [
      settings.error ? radarErrorKind(settings.error) : null,
      session.error ? radarErrorKind(session.error) : null,
      nearby.error ? radarErrorKind(nearby.error) : null,
      actions.start.error ? radarErrorKind(actions.start.error) : null,
      ping.error,
    ],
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
  if (state === 'loading') {
    return (
      <View style={{ padding: space[4] }}>
        <Skeleton height={240} />
      </View>
    );
  }
  if (state === 'restricted') {
    return (
      <EmptyState
        title={t('radar.state.restricted')}
        body={t('radar.state.restrictedBody')}
        action={
          supportEmail ? (
            <Button
              variant="secondary"
              title={t('radar.state.restrictedContact')}
              onPress={() => void Linking.openURL(`mailto:${supportEmail}`)}
            />
          ) : undefined
        }
      />
    );
  }
  if (state === 'consent' || state === 'visibility' || state === 'permission') {
    return (
      <ScrollView
        style={{ backgroundColor: 'transparent' }}
        contentContainerStyle={{ padding: space[4] }}
      >
        <RadarOnboarding
          key={state}
          consentVersion={settings.data?.consentVersion ?? ''}
          defaultMinutes={settings.data?.sessionMinutesDefault ?? 60}
          minutes={minutes}
          permissionDenied={state === 'permission'}
        />
        {state === 'permission' ? (
          <Button
            block
            variant="secondary"
            title={t('radar.permission.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        ) : null}
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScreenHeader title={t('radar.title')} />
      <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3] }}>
        {state === 'off' ? (
          <>
            <Text muted>{t('radar.state.offBody')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {LENGTHS.filter((n) => n <= (settings.data?.sessionMinutesMax ?? 120)).map((n) => (
                <Choice
                  key={n}
                  label={t('radar.start.minutes', { minutes: n })}
                  selected={minutes === n}
                  onPress={() => {
                    setMinutes(n);
                    void prefs?.set(MINUTES_KEY, String(n));
                  }}
                />
              ))}
            </ScrollView>
            <Button
              block
              loading={actions.start.isPending}
              title={t('radar.start')}
              onPress={() =>
                actions.start.mutate(minutes, {
                  onSuccess: () => void background.askForBackground(),
                })
              }
            />
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
              <Text accessibilityRole="timer" style={{ flex: 1 }}>
                {t('radar.countdown', { time: countdownText(left) })}
              </Text>
              <Button
                compact
                variant="secondary"
                title={t('radar.stop')}
                onPress={() => actions.stop.mutate()}
              />
            </View>
            <Button
              block
              variant="danger"
              loading={actions.stop.isPending}
              title={t('radar.hideNow')}
              onPress={() => actions.stop.mutate()}
            />
            {state === 'accuracy' ? (
              <Text accessibilityRole="alert">{t('radar.accuracy.low')}</Text>
            ) : null}
            {state === 'offline' ? <Text>{t('radar.state.offline')}</Text> : null}
            {state === 'error' ? (
              <EmptyState
                title={t('radar.state.error')}
                action={
                  <Button
                    title={t('radar.state.retry')}
                    onPress={() => {
                      ping.clearError();
                      void nearby.refetch();
                    }}
                  />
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
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <Choice
                    label={t('radar.band.all')}
                    selected={filter === 'all'}
                    onPress={() => setFilter('all')}
                  />
                  {RADAR_BANDS.map((b) => (
                    <Choice
                      key={b.band}
                      label={t(b.labelKey)}
                      selected={filter === b.band}
                      onPress={() => setFilter(b.band)}
                    />
                  ))}
                  <Choice
                    kind="checkbox"
                    label={view === 'list' ? t('radar.view.radar') : t('radar.view.list')}
                    selected={view === 'list'}
                    onPress={() => setView(view === 'list' ? 'radar' : 'list')}
                  />
                </ScrollView>
                {view === 'radar' ? (
                  <RadarScope
                    cards={cards}
                    onOpen={setOpen}
                    size={Math.min(width - space[4] * 2, 420)}
                  />
                ) : (
                  <RadarList cards={cards} onOpen={setOpen} />
                )}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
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
    </View>
  );
}
