// @ts-check
import {
  presenceLeft,
  radarDeck,
  radarErrorKind,
  radarHomeState,
  radarSearchState,
  useConfig,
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
import { Button, Card, EmptyState, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, Switch, useWindowDimensions, View } from 'react-native';
import { useShowMatch } from '../../features/match-moment/MatchMoment.jsx';
import { RadarOnboarding } from '../../features/radar/RadarOnboarding.jsx';
import { useRadarBackground } from '../../features/radar/useRadarBackground.js';
import {
  appStateForeground,
  locationPermission,
  readDevicePosition,
} from '../../shared/lib/position.js';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { CampusMap } from '../../widgets/radar/CampusMap.jsx';
import { RadarSwipeCard } from '../../widgets/radar/RadarSwipeCard.jsx';

/**
 * The Radar tab, Radar 2.0 (Phase 29, ADRs 0132 to 0137): Radar ON/OFF (up to 12 hours, also
 * while Vouch is closed when "always" location is allowed), Start Searching with Like and Pass
 * cards, and the campus activity map. Not in the tab bar while `radar.v1` is off.
 */
export function RadarScreen() {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const enabled = useRadarEnabled();
  const supportEmail = useConfig().data?.supportEmail;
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

  useEffect(() => {
    void locationPermission().then(setPermission);
  }, []);

  const ping = useRadarPing({
    active: ready && isOn,
    readPosition: readDevicePosition,
    foreground: appStateForeground,
  });
  // The phone keeps sending while closed only when "always" location is allowed (ADR 0133).
  const background = useRadarBackground(presence.data ? isOn : undefined);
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

  const turnOff = () =>
    actions.off.mutate(undefined, {
      onSuccess: () => {
        search.reset();
        setAnswered(new Set());
      },
    });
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
      offline: t('radar.state.offline'),
      accuracy: t('radar.accuracy.low'),
      error: t('radar.state.error'),
    }),
  );

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScreenHeader title={t('radar.title')} />
      <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3] }}>
        <Card>
          <View style={{ gap: space[2] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
              <Text variant="h2" style={{ flex: 1 }}>
                {isOn ? t('radar.home.on') : t('radar.home.off')}
              </Text>
              <Switch
                accessibilityLabel={isOn ? t('radar.home.turnOff') : t('radar.home.turnOn')}
                value={isOn}
                disabled={actions.on.isPending || actions.off.isPending}
                onValueChange={(next) =>
                  next
                    ? actions.on.mutate(undefined, {
                        onSuccess: () => void background.askForBackground(),
                      })
                    : turnOff()
                }
              />
            </View>
            {state === 'waiting' ? <Text variant="label">{t('radar.home.waiting')}</Text> : null}
            {state === 'hidden' ? <Text variant="label">{t('radar.state.hidden')}</Text> : null}
            <Text
              muted
              accessibilityRole={state === 'error' || state === 'accuracy' ? 'alert' : 'text'}
            >
              {status.get(state) ?? ''}
            </Text>
            {isOn ? (
              <>
                <Text accessibilityRole="timer">{t('radar.home.offIn', left)}</Text>
                <Button
                  compact
                  variant="secondary"
                  loading={actions.on.isPending}
                  title={t('radar.home.renew')}
                  onPress={() => actions.on.mutate()}
                />
              </>
            ) : null}
            {state === 'error' ? (
              <Button
                compact
                variant="secondary"
                title={t('radar.state.retry')}
                onPress={() => {
                  ping.clearError();
                  void presence.refetch();
                }}
              />
            ) : null}
          </View>
        </Card>

        <Card>
          <View style={{ gap: space[3] }}>
            <Text variant="h2">{t('radar.search.title')}</Text>
            <Text muted>{t('radar.search.hint')}</Text>
            {!isOn ? <Text>{t('radar.search.needOn')}</Text> : null}
            {shown === 'waiting' ? <Text>{t('radar.search.waiting')}</Text> : null}
            {shown === 'hidden' ? (
              <EmptyState title={t('radar.state.hidden')} body={t('radar.state.hiddenBody')} />
            ) : null}
            {shown === 'empty' ? (
              <EmptyState title={t('radar.search.empty')} body={t('radar.search.emptyBody')} />
            ) : null}
            {searchKind && searchKind !== 'restricted' && searchKind !== 'disabled' ? (
              <Text accessibilityRole="alert">
                {searchKind === 'inactive' ? t('radar.search.needOn') : t('radar.state.error')}
              </Text>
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
              <Text muted>{t('radar.search.done')}</Text>
            ) : null}
            <Button
              block
              variant={shown === 'results' && deck.length > 0 ? 'secondary' : 'primary'}
              disabled={!isOn}
              loading={search.isPending}
              title={shown === 'idle' ? t('radar.search.start') : t('radar.search.again')}
              onPress={() => {
                setAnswered(new Set());
                setFailed(false);
                search.mutate();
              }}
            />
          </View>
        </Card>

        <Card>
          <View style={{ gap: space[2] }}>
            <Text variant="h2">{t('radar.map.title')}</Text>
            <Text muted>{t('radar.map.hint')}</Text>
            {map.isLoading ? <Skeleton height={160} /> : null}
            {map.isError ? <Text>{t('radar.state.error')}</Text> : null}
            {map.data ? (
              <CampusMap areas={map.data.areas} width={Math.min(width - space[4] * 4, 420)} />
            ) : null}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}
