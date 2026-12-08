// @ts-check
import {
  useCancelEvent,
  useDecideRequests,
  useEventAttendees,
  useEventDetail,
  useJoinRequests,
  useMarkAttendance,
  useRemoveAttendee,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * The host's view: requests (approve or decline in bulk), the waitlist, guests (remove, mark who
 * came after the event; no-shows are never public) and cancelling the event.
 * @param {{ eventId: string, onBack: () => void }} props
 */
export function ManageEvent({ eventId, onBack }) {
  const { space } = useTheme();
  const detail = useEventDetail(eventId);
  const requests = useJoinRequests(eventId, 'requested');
  const waitlist = useJoinRequests(eventId, 'waitlisted');
  const attendees = useEventAttendees(eventId);
  const decide = useDecideRequests();
  const mark = useMarkAttendance();
  const remove = useRemoveAttendee();
  const cancel = useCancelEvent();
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [summary, setSummary] = useState('');
  const e = detail.data;
  const pending = [...(requests.data?.items ?? []), ...(waitlist.data?.items ?? [])];
  const ended = e ? new Date(e.endsAt) < new Date() : false;
  /** @param {'approve' | 'decline'} decision */
  const run = (decision) =>
    decide.mutate(
      { eventId, userIds: selected, decision },
      {
        onSuccess: (r) => {
          setSelected([]);
          setSummary(
            t('events.manage.decided', {
              approved: r.approved,
              declined: r.declined,
              waitlisted: r.waitlisted,
            }),
          );
        },
      },
    );
  return (
    <View style={{ gap: space[3] }}>
      <Button variant="ghost" title={t('events.back')} onPress={onBack} />
      <Text variant="h1">{t('events.manage.title')}</Text>
      {e ? <Text muted>{e.title}</Text> : null}
      <Text variant="h2">{t('events.manage.requests')}</Text>
      {pending.length === 0 ? <Text muted>{t('events.manage.noRequests')}</Text> : null}
      {pending.length > 0 ? (
        <Button
          variant="ghost"
          title={t('events.manage.selectAll')}
          onPress={() =>
            setSelected(selected.length === pending.length ? [] : pending.map((p) => p.userId))
          }
        />
      ) : null}
      {pending.map((p) => (
        <Choice
          key={p.userId}
          kind="checkbox"
          wide
          label={`${p.card?.name ?? ''}${p.status === 'waitlisted' ? ` · ${t('events.manage.waitlist')}` : ''}`}
          selected={selected.includes(p.userId)}
          onPress={() =>
            setSelected(
              selected.includes(p.userId)
                ? selected.filter((u) => u !== p.userId)
                : [...selected, p.userId],
            )
          }
        />
      ))}
      {selected.length > 0 ? (
        <View style={{ gap: space[2] }}>
          <Button
            title={t('events.manage.approveSelected')}
            loading={decide.isPending}
            onPress={() => run('approve')}
          />
          <Button
            variant="secondary"
            title={t('events.manage.declineSelected')}
            loading={decide.isPending}
            onPress={() => run('decline')}
          />
        </View>
      ) : null}
      {summary ? <Text accessibilityRole="alert">{summary}</Text> : null}
      <Text variant="h2">{t('events.manage.attendees')}</Text>
      {ended ? <Text muted>{t('events.manage.markHint')}</Text> : null}
      {(attendees.data?.attendees ?? []).map((/** @type {any} */ a) => (
        <View key={a.userId} style={{ gap: space[1] }}>
          <Text>{a.card?.name ?? ''}</Text>
          {ended ? (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Button
                compact
                variant={a.attended === true ? 'primary' : 'secondary'}
                title={t('events.manage.attended')}
                onPress={() =>
                  mark.mutate({ eventId, body: { marks: [{ userId: a.userId, attended: true }] } })
                }
              />
              <Button
                compact
                variant={a.attended === false ? 'primary' : 'secondary'}
                title={t('events.manage.noShow')}
                onPress={() =>
                  mark.mutate({ eventId, body: { marks: [{ userId: a.userId, attended: false }] } })
                }
              />
            </View>
          ) : (
            <Button
              compact
              variant="ghost"
              title={t('events.manage.remove')}
              onPress={() => remove.mutate({ eventId, userId: a.userId })}
            />
          )}
        </View>
      ))}
      {e && !ended && e.status !== 'cancelled' ? (
        <Button
          variant="secondary"
          title={t('events.manage.cancelEvent')}
          loading={cancel.isPending}
          onPress={() =>
            Alert.alert(t('events.manage.cancelEvent'), t('events.manage.cancelConfirm'), [
              { text: t('events.back'), style: 'cancel' },
              {
                text: t('events.manage.cancelEvent'),
                style: 'destructive',
                onPress: () => cancel.mutate(eventId, { onSuccess: onBack }),
              },
            ])
          }
        />
      ) : null}
    </View>
  );
}
