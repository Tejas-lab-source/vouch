// @ts-check
// The Hub's section tabs are the shared feed Tabs (Phase 25); their styles live in feed.css.
import '@vouch/ui-web/feed.css';
import {
  gossipErrorKind,
  useClubsV1Enabled,
  useCollegeClubs,
  useEventList,
  useFlags,
  useGossipName,
  useGossipPosts,
  useMyCampus,
  visibleHubTabs,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Card, EmptyState, Skeleton, Tabs } from '@vouch/ui-web';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CampusPicker } from '../../features/campus/CampusPicker.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { ClubLogo } from '../../widgets/club-post/PostCard.jsx';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { ClubDirectory } from '../../widgets/club-post/ClubDirectory.jsx';
import { GossipCard } from '../../widgets/gossip/GossipCard.jsx';

/** @param {{ label: string }} props */
function Loading({ label }) {
  return (
    <div role="status" aria-label={label}>
      <Skeleton height={96} />
      <Skeleton height={96} />
    </div>
  );
}

/** Clubs of my college: the Phase 26 directory with `clubs.v1` on, else the plain list. */
function ClubsTab() {
  return useClubsV1Enabled() ? <ClubDirectory /> : <ClubsList />;
}

/** The plain list of my college's clubs (before `clubs.v1`). */
function ClubsList() {
  const clubs = useCollegeClubs('');
  if (clubs.isPending) return <Loading label={t('college.hub.tabs.clubs')} />;
  if (clubs.isError) return <EmptyState title={t('college.hub.error')} />;
  if (clubs.data.length === 0) return <EmptyState title={t('college.hub.clubs.empty')} />;
  return (
    <ul className="w-list">
      {clubs.data.map((/** @type {any} */ c) => (
        <li key={c.clubId}>
          <Link className="w-card w-row" to={`/clubs/${c.clubId}`}>
            <ClubLogo club={c} />
            <span>{c.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Upcoming events at my campus (and college-wide ones). */
function EventsTab() {
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const navigate = useNavigate();
  const list = useEventList({ myCampusOnly: true });
  if (open) {
    // Hosts manage and edit their events on the Events tab.
    return (
      <EventDetail
        eventId={open}
        onBack={() => setOpen(null)}
        onManage={() => void navigate('/events')}
        onEdit={() => void navigate('/events')}
      />
    );
  }
  if (list.isPending) return <Loading label={t('college.hub.tabs.events')} />;
  if (list.isError) return <EmptyState title={t('college.hub.error')} />;
  const items = list.data?.items ?? [];
  return (
    <div className="w-stack">
      {items.length === 0 ? (
        <EmptyState title={t('college.hub.events.empty')} />
      ) : (
        <ul className="w-list">
          {items.map((/** @type {any} */ e) => (
            <EventCard key={e.eventId} event={e} onOpen={setOpen} />
          ))}
        </ul>
      )}
      <Link className="v-button v-button--secondary" to="/events">
        {t('college.hub.events.all')}
      </Link>
    </div>
  );
}

/** Live Gossip posts from my campus (and those with no campus). */
function GossipTab() {
  const name = useGossipName();
  const feed = useGossipPosts({ campus: 'mine' });
  if (feed.isPending) return <Loading label={name} />;
  if (feed.isError) {
    const kind = gossipErrorKind(feed.error);
    return (
      <EmptyState
        title={
          kind === 'consent' ? t('college.hub.gossip.consent', { name }) : t('college.hub.error')
        }
        action={
          <Link className="v-button v-button--secondary" to="/gossip">
            {t('college.hub.gossip.open', { name })}
          </Link>
        }
      />
    );
  }
  if (feed.posts.length === 0) return <EmptyState title={t('college.hub.gossip.empty')} />;
  return (
    <div className="w-stack">
      {feed.posts.map((/** @type {any} */ p) => (
        <GossipCard key={p.id} post={p} />
      ))}
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          loading={feed.isFetchingNextPage}
          onClick={() => void feed.fetchNextPage()}
        >
          {t('college.hub.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

/** Search preset to my college only (owner decision O7: no campus filter in Search). @param {{ context: import('@vouch/features-core').CampusContext }} props */
function PeopleTab({ context }) {
  const college = context.college.shortName ?? context.college.name;
  return (
    <Card className="w-stack">
      <p>{t('college.hub.people.body', { college })}</p>
      <Link
        className="v-button v-button--primary"
        to={`/search?college=${encodeURIComponent(context.college.id)}`}
      >
        {t('college.hub.people.open', { college })}
      </Link>
    </Card>
  );
}

/**
 * The College Hub (Phase 26, stage B): `/college`, opened from the header chip. Tabs for Clubs,
 * Events, Gossip and People, each shown only while its feature's flag is on. While the student
 * has not picked a campus, every tab shows the campus picker instead of data.
 */
export function CollegeHubPage() {
  const flags = useFlags();
  const tabs = visibleHubTabs(flags);
  const campus = useMyCampus({ enabled: tabs.length > 0 });
  const [chosen, setChosen] = useState(/** @type {string | null} */ (null));
  if (flags['college_hub.v1'] !== true) return <EmptyState title={t('college.hub.disabled')} />;
  if (campus.isPending) return <Loading label={t('college.hub.title')} />;
  if (campus.isError) {
    return (
      <EmptyState
        title={t('college.hub.error')}
        action={
          <Button variant="secondary" onClick={() => void campus.refetch()}>
            {t('college.hub.retry')}
          </Button>
        }
      />
    );
  }
  const context = campus.data;
  const active = tabs.find((tab) => tab.id === chosen) ?? tabs.at(0);
  return (
    <div className="w-page w-stack">
      <h1 className="w-title">
        <span aria-hidden="true">🎓 </span>
        {context.label}
      </h1>
      {active ? (
        <>
          <Tabs
            label={t('college.hub.tabs.label')}
            value={active.id}
            tabs={tabs.map((tab) => ({ id: tab.id, label: tx(tab.labelKey) }))}
            onChange={setChosen}
            idPrefix="hub"
            sticky
          />
          <div
            id="hub-panel"
            role="tabpanel"
            aria-labelledby={`hub-${active.id}`}
            className="w-hub__panel"
          >
            {context.needsCampus ? (
              <Card className="w-stack">
                <h2 className="w-subtitle">{t('campus.picker.title')}</h2>
                <p>{t('college.hub.pickCampus', { campusTab: tx(active.labelKey) })}</p>
                <CampusPicker context={context} />
              </Card>
            ) : active.id === 'clubs' ? (
              <ClubsTab />
            ) : active.id === 'events' ? (
              <EventsTab />
            ) : active.id === 'gossip' ? (
              <GossipTab />
            ) : (
              <PeopleTab context={context} />
            )}
          </div>
        </>
      ) : (
        <EmptyState title={t('college.hub.noTabs')} />
      )}
    </div>
  );
}
