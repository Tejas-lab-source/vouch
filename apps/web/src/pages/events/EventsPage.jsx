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
import { Button, EmptyState, Skeleton } from '@vouch/ui-web';
import { useState } from 'react';
import { EventCard } from '../../features/events/EventCard.jsx';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { EventForm } from '../../features/events/EventForm.jsx';
import { HostApply } from '../../features/events/HostApply.jsx';
import { ManageEvent } from '../../features/events/ManageEvent.jsx';

/** @typedef {{ name: 'list' } | { name: 'mine' } | { name: 'host' } | { name: 'detail', id: string } | { name: 'manage', id: string } | { name: 'form', event?: any }} View */

/** @param {{ onOpen: (id: string) => void }} props */
function MyEvents({ onOpen }) {
  const [role, setRole] = useState(
    /** @type {'going' | 'requested' | 'hosting' | 'past'} */ ('going'),
  );
  const mine = useMyEvents(role);
  return (
    <section className="w-stack">
      <h2 className="w-subtitle">{t('events.mine.title')}</h2>
      <div className="w-row" role="tablist">
        {MY_EVENT_ROLES.map((r) => (
          <Button
            key={r.value}
            role="tab"
            aria-selected={role === r.value}
            variant={role === r.value ? 'primary' : 'secondary'}
            onClick={() => setRole(r.value)}
          >
            {tx(r.labelKey)}
          </Button>
        ))}
      </div>
      {mine.isLoading ? <Skeleton /> : null}
      {mine.data && mine.data.items.length === 0 ? (
        <p className="w-muted">{t('events.mine.empty')}</p>
      ) : null}
      <ul className="w-list">
        {(mine.data?.items ?? []).map((/** @type {any} */ e) => (
          <EventCard key={e.eventId} event={e} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The Events tab (Phase 23): sections and filters, "My events", host application, details,
 * creating and managing events. Not in the tab bar while `events.v1` is off. The views are held
 * here (no deep links), so nothing about an event, and never an address, goes into a URL.
 */
export function EventsPage() {
  const enabled = useEventsEnabled();
  const config = useEventsConfig({ enabled });
  const host = useEventHost();
  const [view, setView] = useState(/** @type {View} */ ({ name: 'list' }));
  const [section, setSection] = useState(/** @type {string | undefined} */ (undefined));
  const [category, setCategory] = useState('');
  const [free, setFree] = useState(false);
  const [women, setWomen] = useState(false);
  const [college, setCollege] = useState(false);
  const list = useEventList(
    {
      ...(section ? { section } : {}),
      ...(category ? { category } : {}),
      ...(free ? { cost: 'free' } : {}),
      ...(women ? { womenOnly: true } : {}),
      ...(college ? { myCollegeOnly: true } : {}),
    },
    { enabled: enabled && view.name === 'list' },
  );
  const back = () => setView({ name: 'list' });
  const open = (/** @type {string} */ id) => setView({ name: 'detail', id });

  if (!enabled || config.data?.enabled === false) {
    return (
      <div className="w-page w-page--narrow w-stack">
        <EmptyState title={t('events.disabled')} />
      </div>
    );
  }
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
    body = <ManageEvent eventId={view.id} onBack={() => open(view.id)} />;
  } else if (view.name === 'form') {
    body = <EventForm event={view.event} onDone={(res) => (res ? back() : back())} />;
  } else if (view.name === 'host') {
    body = <HostApply onBack={back} />;
  } else if (view.name === 'mine') {
    body = (
      <>
        <Button variant="ghost" onClick={back}>
          {t('events.back')}
        </Button>
        <MyEvents onOpen={open} />
      </>
    );
  } else {
    body = (
      <>
        <h1 className="w-title">{t('events.title')}</h1>
        <p className="w-muted">{t('events.intro')}</p>
        <div className="w-row">
          <Button variant="secondary" onClick={() => setView({ name: 'mine' })}>
            {t('events.mine.title')}
          </Button>
          {host.data?.isHost && !host.data.paused ? (
            <Button onClick={() => setView({ name: 'form' })}>{t('events.host.cta')}</Button>
          ) : (
            <Button onClick={() => setView({ name: 'host' })}>{t('events.apply.title')}</Button>
          )}
        </div>
        <div className="w-row" role="group" aria-label={t('events.filters.title')}>
          <Button
            variant={section === undefined ? 'primary' : 'secondary'}
            onClick={() => setSection(undefined)}
          >
            {t('events.filters.any')}
          </Button>
          {EVENT_SECTIONS.map((s) => (
            <Button
              key={s.value}
              variant={section === s.value ? 'primary' : 'secondary'}
              aria-pressed={section === s.value}
              onClick={() => setSection(s.value)}
            >
              {tx(s.labelKey)}
            </Button>
          ))}
        </div>
        <div className="w-row">
          <label className="w-row">
            {t('events.filters.category')}
            <select
              className="v-input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">{t('events.filters.any')}</option>
              {(config.data?.categories ?? [])
                .filter((/** @type {any} */ c) => c.available)
                .map((/** @type {any} */ c) => (
                  <option key={c.key} value={c.key}>
                    {c.emoji} {c.label}
                  </option>
                ))}
            </select>
          </label>
          <label className="w-row">
            <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />
            {t('events.filters.free')}
          </label>
          <label className="w-row">
            <input type="checkbox" checked={women} onChange={(e) => setWomen(e.target.checked)} />
            {t('events.filters.womenOnly')}
          </label>
          <label className="w-row">
            <input
              type="checkbox"
              checked={college}
              onChange={(e) => setCollege(e.target.checked)}
            />
            {t('events.filters.myCollege')}
          </label>
        </div>
        {list.isLoading ? <Skeleton /> : null}
        {list.isError ? (
          <p role="alert">
            {t('events.error')}{' '}
            <Button variant="ghost" onClick={() => list.refetch()}>
              {t('events.retry')}
            </Button>
          </p>
        ) : null}
        {list.data && list.data.items.length === 0 ? (
          <EmptyState title={t('events.empty')} />
        ) : null}
        <ul className="w-list" aria-label={t('events.title')}>
          {(list.data?.items ?? []).map((/** @type {any} */ e) => (
            <EventCard key={e.eventId} event={e} onOpen={open} />
          ))}
        </ul>
      </>
    );
  }
  return <div className="w-page w-page--narrow w-stack">{body}</div>;
}
