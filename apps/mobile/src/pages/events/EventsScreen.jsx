// @ts-check
import {
  EVENT_SECTIONS,
  MY_EVENT_ROLES,
  useEventHost,
  useEventList,
  useEventsConfig,
  useEventsEnabled,
  useMyEvents,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, EmptyState, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { EventCard } from '../../features/events/EventCard.jsx';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { EventForm } from '../../features/events/EventForm.jsx';
import { HostApply } from '../../features/events/HostApply.jsx';
import { ManageEvent } from '../../features/events/ManageEvent.jsx';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';

/** @typedef {{ name: 'list' } | { name: 'mine' } | { name: 'host' } | { name: 'detail', id: string } | { name: 'manage', id: string } | { name: 'form', event?: any }} Screen */

/** @param {{ onOpen: (id: string) => void }} props */
function MyEvents({ onOpen }) {
  const { space } = useTheme();
  const [role, setRole] = useState(
    /** @type {'going' | 'requested' | 'hosting' | 'past'} */ ('going'),
  );
  const mine = useMyEvents(role);
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="h2">{t('events.mine.title')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {MY_EVENT_ROLES.map((r) => (
          <Choice
            key={r.value}
            label={tx(r.labelKey)}
            selected={role === r.value}
            onPress={() => setRole(r.value)}
          />
        ))}
      </View>
      {mine.isLoading ? <Skeleton height={120} /> : null}
      {mine.data && mine.data.items.length === 0 ? (
        <Text muted>{t('events.mine.empty')}</Text>
      ) : null}
      {(mine.data?.items ?? []).map((/** @type {any} */ e) => (
        <EventCard key={e.eventId} event={e} onOpen={onOpen} />
      ))}
    </View>
  );
}

/**
 * The Events tab (Phase 23): sections and filters, "My events", host application, details,
 * creating and managing events. Not in the tab bar while `events.v1` is off. The views are held
 * here (no deep links), so nothing about an event, and never an address, goes into a URL.
 */
export function EventsScreen() {
  const { space } = useTheme();
  const enabled = useEventsEnabled();
  const config = useEventsConfig({ enabled });
  const host = useEventHost();
  const [view, setView] = useState(/** @type {Screen} */ ({ name: 'list' }));
  const [section, setSection] = useState(/** @type {string | undefined} */ (undefined));
  const [category, setCategory] = useState('');
  const [free, setFree] = useState(false);
  const [women, setWomen] = useState(false);
  const [college, setCollege] = useState(false);
  const list = useEventList(
    {
      ...(section ? { section } : {}),
      ...(category ? { category } : {}),
      ...(free ? { cost: /** @type {const} */ ('free') } : {}),
      ...(women ? { womenOnly: true } : {}),
      ...(college ? { myCollegeOnly: true } : {}),
    },
    { enabled: enabled && view.name === 'list' },
  );
  const back = () => setView({ name: 'list' });
  const open = (/** @type {string} */ id) => setView({ name: 'detail', id });

  if (!enabled || config.data?.enabled === false)
    return <EmptyState title={t('events.disabled')} />;
  let body;
  if (view.name === 'detail') {
    body = (
      <EventDetail
        eventId={view.id}
        onBack={back}
        onManage={(id) => setView({ name: 'manage', id })}
        onEdit={(event) => setView({ name: 'form', event })}
      />
    );
  } else if (view.name === 'manage') {
    const id = view.id;
    body = <ManageEvent eventId={id} onBack={() => open(id)} />;
  } else if (view.name === 'form') {
    body = <EventForm event={view.event} onDone={back} />;
  } else if (view.name === 'host') {
    body = <HostApply onBack={back} />;
  } else if (view.name === 'mine') {
    body = (
      <View style={{ gap: space[3] }}>
        <Button variant="ghost" title={t('events.back')} onPress={back} />
        <MyEvents onOpen={open} />
      </View>
    );
  } else {
    body = (
      <View style={{ gap: space[3] }}>
        <Text muted>{t('events.intro')}</Text>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button
            variant="secondary"
            title={t('events.mine.title')}
            onPress={() => setView({ name: 'mine' })}
          />
          {host.data?.isHost && !host.data.paused ? (
            <Button title={t('events.host.cta')} onPress={() => setView({ name: 'form' })} />
          ) : (
            <Button title={t('events.apply.title')} onPress={() => setView({ name: 'host' })} />
          )}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Choice
            label={t('events.filters.any')}
            selected={section === undefined}
            onPress={() => setSection(undefined)}
          />
          {EVENT_SECTIONS.map((s) => (
            <Choice
              key={s.value}
              label={tx(s.labelKey)}
              selected={section === s.value}
              onPress={() => setSection(s.value)}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Choice
            label={t('events.filters.any')}
            selected={category === ''}
            onPress={() => setCategory('')}
          />
          {(config.data?.categories ?? [])
            .filter((/** @type {any} */ c) => c.available)
            .map((/** @type {any} */ c) => (
              <Choice
                key={c.key}
                label={`${c.emoji} ${c.label}`}
                selected={category === c.key}
                onPress={() => setCategory(c.key)}
              />
            ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Choice
            kind="checkbox"
            label={t('events.filters.free')}
            selected={free}
            onPress={() => setFree(!free)}
          />
          <Choice
            kind="checkbox"
            label={t('events.filters.womenOnly')}
            selected={women}
            onPress={() => setWomen(!women)}
          />
          <Choice
            kind="checkbox"
            label={t('events.filters.myCollege')}
            selected={college}
            onPress={() => setCollege(!college)}
          />
        </View>
        {list.isLoading ? <Skeleton height={160} /> : null}
        {list.isError ? (
          <View style={{ gap: space[2] }}>
            <Text accessibilityRole="alert">{t('events.error')}</Text>
            <Button
              variant="secondary"
              title={t('events.retry')}
              onPress={() => void list.refetch()}
            />
          </View>
        ) : null}
        {list.data && list.data.items.length === 0 ? (
          <EmptyState title={t('events.empty')} />
        ) : null}
        {(list.data?.items ?? []).map((/** @type {any} */ e) => (
          <EventCard key={e.eventId} event={e} onOpen={open} />
        ))}
      </View>
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{ padding: space[4], gap: space[3] }}
      keyboardShouldPersistTaps="handled"
    >
      {view.name === 'list' ? <ScreenHeader title={t('events.title')} /> : null}
      {body}
    </ScrollView>
  );
}
