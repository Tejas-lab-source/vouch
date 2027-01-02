// @ts-check
import {
  clockTime,
  FREE_NOW_ACTIVITIES,
  FREE_NOW_AUDIENCES,
  freeNowStarterKeys,
  freeNowScreen,
  minutesLeft,
  sharedLabel,
  sharedThings,
  useFreeNow,
  useFreeNowActions,
  useFreeNowCampus,
  useFreeNowEnabled,
  useFreeNowIntro,
  useMyProfile,
  useSetCampus,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import {
  Avatar,
  Button,
  EmptyState,
  Sheet,
  Skeleton,
  StatusBadge,
  Text,
  Toast,
  useTheme,
} from '@vouch/ui-native';
import { useEffect, useState } from 'react';
import { Image, RefreshControl, ScrollView, Share, View } from 'react-native';
import { useRouter } from 'expo-router';

/** Re-renders twice a minute so "minutes left" and expiry stay right (no request is made). */
function useTick() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Phase 34 — Free now, a tab inside Discover (flag `free_now.v1`). Never asks for the location:
 * it is "free for an hour" on your own campus. Read on open, on pull-to-refresh and when the
 * realtime connection says a wave arrived; the server decides everything it shows.
 */
/**
 * @param {{ campusChoices?: (props: { campuses: any[], value: string | null, onChange: (id: string) => void, label: string }) => import('react').ReactNode }} props
 * `campusChoices` renders the existing campus choices (passed in by the screen: features do not
 * import each other).
 */
export function FreeNowTab({ campusChoices }) {
  const { space } = useTheme();
  const view = useFreeNow();
  const now = useTick();
  const screen = freeNowScreen(view, { now });
  const actions = useFreeNowActions();
  // The opened wave is kept as it was shown, so reading the list again never closes it.
  const [wave, setOpenWave] = useState(/** @type {any} */ (null));
  const data = /** @type {any} */ (view.data);
  return (
    <ScrollView
      contentContainerStyle={{ padding: space[4], gap: space[4] }}
      refreshControl={
        <RefreshControl refreshing={view.isRefetching} onRefresh={() => void view.refetch()} />
      }
      testID="free-now"
    >
      {screen === 'loading' ? <Skeleton height={180} /> : null}
      {screen === 'offline' ? <EmptyState title={t('freeNow.offline')} /> : null}
      {screen === 'error' || screen === 'disabled' ? (
        <EmptyState
          title={t('freeNow.error')}
          action={
            <Button
              variant="secondary"
              title={t('freeNow.retry')}
              onPress={() => void view.refetch()}
            />
          }
        />
      ) : null}
      {screen === 'campus' ? <CampusStep campusChoices={campusChoices} /> : null}
      {screen === 'expired' ? (
        <EmptyState title={t('freeNow.expired.title')} body={t('freeNow.expired.body')} />
      ) : null}
      {screen === 'not_free' || screen === 'expired' ? <StartStep actions={actions} /> : null}
      {screen === 'quiet' || screen === 'list' ? (
        <>
          <FreeBar me={data.me} now={now} actions={actions} />
          {data.waves.map((/** @type {any} */ w) => (
            <Button
              key={w.waveId}
              variant="secondary"
              title={t('freeNow.incoming.title', { name: w.card.name })}
              onPress={() => setOpenWave(w)}
            />
          ))}
          {screen === 'quiet' ? (
            <QuietStep />
          ) : (
            <PeopleList people={data.people} actions={actions} />
          )}
        </>
      ) : null}
      {wave ? (
        <IncomingWave wave={wave} actions={actions} onClose={() => setOpenWave(null)} />
      ) : null}
    </ScrollView>
  );
}

/** @param {{ campusChoices?: (props: any) => import('react').ReactNode }} props */
function CampusStep({ campusChoices }) {
  const campus = useFreeNowCampus();
  const save = useSetCampus();
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  return (
    <View style={{ gap: 12 }}>
      <Text variant="h2" accessibilityRole="header">
        {t('freeNow.campus.title')}
      </Text>
      <Text muted>{t('freeNow.campus.body')}</Text>
      {campus.data ? (
        (campusChoices?.({
          campuses: campus.data.campuses,
          value: choice,
          onChange: setChoice,
          label: t('campus.picker.title'),
        }) ?? null)
      ) : (
        <Skeleton height={120} />
      )}
      <Button
        title={t('freeNow.campus.button')}
        disabled={!choice}
        loading={save.isPending}
        onPress={() => choice && save.mutate({ campusId: choice })}
      />
    </View>
  );
}

/**
 * @param {{ legend: string, values: readonly string[], value: string, onChange: (v: string) => void, label: (v: string) => string }} props
 */
function Choices({ legend, values, value, onChange, label }) {
  const { space } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={legend} style={{ gap: space[2] }}>
      <Text variant="label">{legend}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {values.map((v) => (
          <Button
            key={v}
            compact
            variant="secondary"
            selected={value === v}
            title={label(v)}
            onPress={() => onChange(v)}
          />
        ))}
      </View>
    </View>
  );
}

/** @param {{ actions: ReturnType<typeof useFreeNowActions> }} props */
function StartStep({ actions }) {
  const [activity, setActivity] = useState('chai');
  const [audience, setAudience] = useState('everyone');
  return (
    <View style={{ gap: 16 }}>
      <Text variant="h2" accessibilityRole="header">
        {t('freeNow.start.title')}
      </Text>
      <Choices
        legend={t('freeNow.start.activity')}
        values={FREE_NOW_ACTIVITIES}
        value={activity}
        onChange={setActivity}
        label={(v) => tx(`freeNow.activity.${v}`)}
      />
      <Choices
        legend={t('freeNow.start.audience')}
        values={FREE_NOW_AUDIENCES}
        value={audience}
        onChange={setAudience}
        label={(v) => tx(`freeNow.audience.${v}`)}
      />
      {actions.start.isError ? <Toast tone="error" message={t('freeNow.error')} /> : null}
      <Button
        testID="free-now-start"
        title={t('freeNow.start.button')}
        loading={actions.start.isPending}
        onPress={() => actions.start.mutate({ activity, audience })}
      />
      <Text variant="caption" muted>
        {t('freeNow.start.note')}
      </Text>
    </View>
  );
}

/** @param {{ me: any, now: number, actions: ReturnType<typeof useFreeNowActions> }} props */
function FreeBar({ me, now, actions }) {
  const { colors, space, radius } = useTheme();
  if (!me) return null;
  return (
    <View
      accessibilityRole="summary"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: space[3],
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        borderRadius: radius.card,
        backgroundColor: colors.surface,
      }}
    >
      <View>
        <Text variant="label">{tx(`freeNow.bar.${me.activity}`)}</Text>
        <Text variant="caption" muted>
          {t('freeNow.bar.left', { n: minutesLeft(me.endsAt, now) })}
        </Text>
      </View>
      <Button
        compact
        variant="secondary"
        title={t('freeNow.bar.done')}
        loading={actions.end.isPending}
        onPress={() => actions.end.mutate()}
      />
    </View>
  );
}

/** @param {{ people: any[], actions: ReturnType<typeof useFreeNowActions> }} props */
function PeopleList({ people, actions }) {
  const { colors, space, radius } = useTheme();
  const me = useMyProfile();
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="h2" accessibilityRole="header">
        {t('freeNow.list.title')}
      </Text>
      {people.map((p) => {
        const common = sharedThings(me.data, p.card, 1).at(0);
        return (
          <View
            key={p.card.userId}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              padding: space[3],
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              borderRadius: radius.card,
              backgroundColor: colors.surface,
            }}
          >
            <Avatar uri={p.card.photos.at(0)?.w400 ?? null} alt="" name={p.card.name} size={56} />
            <View style={{ flex: 1 }}>
              <Text variant="label">
                {p.card.name}, {p.card.age}
              </Text>
              <Text variant="caption" muted>
                {tx(`freeNow.until.${p.activity}`, { time: clockTime(p.until) })}
              </Text>
              {common ? (
                <Text variant="caption" muted>
                  {t('freeNow.common', { thing: sharedLabel(common) })}
                </Text>
              ) : null}
            </View>
            <Button
              compact
              variant="secondary"
              disabled={p.waved}
              title={p.waved ? t('freeNow.waved') : t('freeNow.wave')}
              accessibilityLabel={
                p.waved ? t('freeNow.waved') : t('freeNow.waveLabel', { name: p.card.name })
              }
              onPress={() => actions.wave.mutate(p.card.userId)}
            />
          </View>
        );
      })}
      <Text variant="caption" muted>
        {t('freeNow.list.note')}
      </Text>
    </View>
  );
}

function QuietStep() {
  return (
    <EmptyState
      title={t('freeNow.quiet.title')}
      body={t('freeNow.quiet.body')}
      action={
        <Button
          variant="secondary"
          title={t('freeNow.quiet.invite')}
          onPress={() => void Share.share({ message: t('freeNow.quiet.shareText') })}
        />
      }
    />
  );
}

/** @param {{ wave: any, actions: ReturnType<typeof useFreeNowActions>, onClose: () => void }} props */
function IncomingWave({ wave, actions, onClose }) {
  const router = useRouter();
  const me = useMyProfile();
  const { radius } = useTheme();
  const common = sharedThings(me.data, wave.card, 2);
  const name = wave.card.name;
  return (
    <Sheet open onClose={onClose} title={t('freeNow.incoming.title', { name })}>
      <Image
        source={{ uri: wave.card.photos.at(0)?.w1080 }}
        accessibilityLabel={name}
        style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: radius.card }}
      />
      <Text muted>{tx(`freeNow.until.${wave.activity}`, { time: clockTime(wave.until) })}</Text>
      {wave.card.verification ? (
        <StatusBadge status="verified">{t('freeNow.incoming.verified')}</StatusBadge>
      ) : null}
      {common.length > 0 ? (
        <Text muted>
          {t('freeNow.incoming.common')}: {common.map(sharedLabel).join(', ')}
        </Text>
      ) : null}
      <Button
        title={t('freeNow.incoming.back')}
        loading={actions.waveBack.isPending}
        onPress={() =>
          actions.waveBack.mutate(wave.waveId, {
            onSuccess: (r) => {
              onClose();
              router.push(`/chat/${r.matchId}`);
            },
          })
        }
      />
      <Button
        variant="ghost"
        title={t('freeNow.incoming.notNow')}
        onPress={() => {
          actions.dismiss.mutate(wave.waveId);
          onClose();
        }}
      />
      <Text variant="caption" muted>
        {t('freeNow.incoming.note', { name })}
      </Text>
    </Sheet>
  );
}

/**
 * "You both waved" and three ready lines in a chat made by two waves (`chat.starters`). Tapping
 * one sends it as a normal message; typing is always allowed. Only while the chat is empty.
 * @param {{ conversationId: string, empty: boolean, onSend: (body: string) => unknown }} props
 */
export function FreeNowStarters({ conversationId, empty, onSend }) {
  const { space } = useTheme();
  const enabled = useFreeNowEnabled();
  const intro = useFreeNowIntro(conversationId, { enabled: enabled && empty });
  if (!enabled || !empty || !intro.data) return null;
  return (
    <View style={{ paddingHorizontal: space[3], gap: space[2] }} testID="free-now-starters">
      <Text variant="label">{t('freeNow.chat.bothWaved')}</Text>
      <Text variant="caption" muted>
        {t('freeNow.chat.pick')}
      </Text>
      {freeNowStarterKeys(intro.data).map((key) => (
        <Button
          key={key}
          variant="secondary"
          compact
          title={tx(key)}
          onPress={() => void onSend(tx(key))}
        />
      ))}
    </View>
  );
}
