// @ts-check
import {
  clockTime,
  MEET_STATUS_KEY,
  MEET_TIME_KEY,
  MEET_TIMES,
  meetStage,
  nextMeetStatus,
  parseGameCard,
  useMeet,
  useMeetActions,
  useMeetEnabled,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Sheet, StatusBadge, Text, Toast, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';

/** @param {string} status */
const statusLabel = (status) =>
  tx(new Map(Object.entries(MEET_STATUS_KEY)).get(status) ?? 'meet.status.notLeft');

/**
 * Phase 34 — Meet here in a chat (flag `meet_here.v1`): a place from a short staff list of busy
 * public places, a time, and each person's own status. No location is asked for or shown. The
 * mobile app shows the list only (the map image lives in the web app).
 * @param {{ conversationId: string, user?: { name: string } | null }} props
 */
export function MeetBar({ conversationId, user }) {
  const { colors, space, radius } = useTheme();
  const enabled = useMeetEnabled();
  const meet = useMeet(conversationId, { enabled });
  const actions = useMeetActions(conversationId);
  const [picking, setPicking] = useState(false);
  const data = /** @type {any} */ (meet.data);
  if (!enabled || !data) return null;
  const plan = data.plan;
  const stage = meetStage(plan);
  const name = user?.name ?? '';
  const open = stage === 'none' || stage === 'closed';
  if (!data.available && open) return null;
  const failed = [actions.ask, actions.answer, actions.status, actions.cancel].some(
    (m) => m.isError,
  );
  const box = {
    gap: space[2],
    padding: space[3],
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  };
  const next = plan ? nextMeetStatus(plan.myStatus) : null;
  return (
    <View style={{ paddingHorizontal: space[3], paddingVertical: space[2], gap: space[2] }}>
      {failed ? <Toast tone="error" message={t('meet.error')} /> : null}
      {open ? (
        <Button variant="ghost" title={t('meet.open')} onPress={() => setPicking(true)} />
      ) : null}
      {stage === 'waiting' ? (
        <Text muted>
          {t('meet.card.ask', { place: plan.place.name })} · {clockTime(plan.meetAt)} ·{' '}
          {t('meet.card.waiting', { name })}
        </Text>
      ) : null}
      {stage === 'asked_me' ? (
        <View style={box}>
          <Text variant="label">{t('meet.card.ask', { place: plan.place.name })}</Text>
          <Text muted>{t('meet.card.at', { time: clockTime(plan.meetAt) })}</Text>
          <Button
            title={t('meet.card.ok')}
            loading={actions.answer.isPending}
            onPress={() => actions.answer.mutate({ planId: plan.id, answer: 'ok' })}
          />
          <Button
            variant="secondary"
            title={t('meet.card.other')}
            onPress={() => setPicking(true)}
          />
          <Button
            variant="ghost"
            title={t('meet.card.notToday')}
            onPress={() => actions.answer.mutate({ planId: plan.id, answer: 'not_today' })}
          />
          <Text variant="caption" muted>
            {t('meet.card.note', { name })}
          </Text>
        </View>
      ) : null}
      {stage === 'accepted' || stage === 'both_here' ? (
        <View style={box}>
          <Text variant="label">{t('meet.plan.title', { place: plan.place.name })}</Text>
          <Text muted>
            {t('meet.card.at', { time: clockTime(plan.meetAt) })}
            {plan.place.spot ? ` · ${t('meet.plan.spot', { spot: plan.place.spot })}` : ''}
          </Text>
          {stage === 'both_here' ? (
            <StatusBadge status="verified">{t('meet.plan.bothHere')}</StatusBadge>
          ) : null}
          <Text>
            {t('meet.plan.you')}: {statusLabel(plan.myStatus)}
          </Text>
          <Text>
            {name}: {statusLabel(plan.theirStatus)}
          </Text>
          {next ? (
            <Button
              title={t(next === 'on_the_way' ? 'meet.action.onMyWay' : 'meet.action.here')}
              loading={actions.status.isPending}
              onPress={() => actions.status.mutate({ planId: plan.id, status: next })}
            />
          ) : null}
          <Button
            variant="ghost"
            title={t('meet.action.cantMake')}
            onPress={() => actions.cancel.mutate(plan.id)}
          />
        </View>
      ) : null}
      {picking ? (
        <Picker
          data={data}
          name={name}
          busy={actions.ask.isPending}
          onClose={() => setPicking(false)}
          onAsk={(body) => actions.ask.mutate(body, { onSuccess: () => setPicking(false) })}
        />
      ) : null}
    </View>
  );
}

/**
 * @param {{ data: any, name: string, busy: boolean, onClose: () => void, onAsk: (b: { placeId: string, inMinutes: 0 | 10 | 20 }) => void }} props
 */
function Picker({ data, name, busy, onClose, onAsk }) {
  const { space } = useTheme();
  const [placeId, setPlaceId] = useState(
    /** @type {string | null} */ (data.places.at(0)?.id ?? null),
  );
  const [when, setWhen] = useState(/** @type {0 | 10 | 20} */ (10));
  return (
    <Sheet open onClose={onClose} title={t('meet.picker.title')}>
      <Text variant="label">{t('meet.picker.list')}</Text>
      <View accessibilityRole="radiogroup" style={{ gap: space[2] }}>
        {data.places.map((/** @type {any} */ p) => (
          <Button
            key={p.id}
            variant="secondary"
            selected={placeId === p.id}
            title={p.note ? `${p.name} · ${p.note}` : p.name}
            onPress={() => setPlaceId(p.id)}
          />
        ))}
      </View>
      <Text variant="label">{t('meet.picker.when')}</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space[2] }}>
        {MEET_TIMES.map((m) => (
          <Button
            key={m}
            compact
            variant="secondary"
            selected={when === m}
            title={tx(new Map(Object.entries(MEET_TIME_KEY)).get(String(m)) ?? 'meet.time.now')}
            onPress={() => setWhen(m)}
          />
        ))}
      </View>
      <Button
        title={t('meet.picker.ask', { name })}
        loading={busy}
        disabled={!placeId}
        onPress={() => placeId && onAsk({ placeId, inMinutes: when })}
      />
      <Text variant="caption" muted>
        {t('meet.picker.note')}
      </Text>
    </Sheet>
  );
}

/** A `meet` message in the chat history: one short neutral line. @param {{ message: { body: string } }} props */
export function MeetCard({ message }) {
  const card = parseGameCard(message.body);
  if (!card) return null;
  let text = '';
  if (card.c === 'ask') {
    text = `${t('meet.card.ask', { place: String(card.p ?? '') })} ${
      typeof card.at === 'string' ? t('meet.card.at', { time: clockTime(card.at) }) : ''
    }`;
  } else if (card.c === 'ok') text = t('meet.card.ok');
  else if (card.c === 'no') text = t('meet.card.declined');
  else if (card.c === 'cancel') text = t('meet.card.cancelled');
  else return null;
  return <Text muted>{text}</Text>;
}
