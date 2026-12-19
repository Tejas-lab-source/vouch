// @ts-check
import { clubInitials } from '@vouch/domain';
import '@vouch/ui-web/feed.css';
import './feed-v2.css';
import {
  useFeedHighlights,
  useFeedV2,
  useFlags,
  useGossipEnabled,
  useMyProfile,
  useNewPostsCheck,
  usePrefetchFeedTabs,
  useFeedTabs,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import {
  EmptyState,
  Icon,
  icons,
  Illustration,
  InfiniteScrollSentinel,
  NewPostsPill,
  Sheet,
  Skeleton,
  StoriesRow,
  StoryRing,
  Tabs,
} from '@vouch/ui-web';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FeedItem, FollowButton } from '../../widgets/club-post/FeedCards.jsx';
import { ClubLogo } from '../../widgets/club-post/PostCard.jsx';

// The story viewer and the event sheet load on first use (their own chunks).
const StoryOverlay = lazy(() => import('./StoryOverlay.jsx'));
const EventDetail = lazy(async () => ({
  default: (await import('../../features/events/EventDetail.jsx')).EventDetail,
}));

const SEEN_KEY = 'vouch.feed.storiesSeen';

/** Stories I have seen (id → latestAt), kept on this device only. */
function readSeen() {
  try {
    const raw = globalThis.localStorage?.getItem(SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return new Map(Object.entries(parsed && typeof parsed === 'object' ? parsed : {}));
  } catch {
    return new Map();
  }
}

/** @param {Map<string, unknown>} seen */
function writeSeen(seen) {
  try {
    // Keep the newest 100 only.
    globalThis.localStorage?.setItem(
      SEEN_KEY,
      JSON.stringify(Object.fromEntries([...seen].slice(-100))),
    );
  } catch {
    // Storage blocked: seen state lasts for this visit only.
  }
}

/** The story ring's picture: a club logo, or an icon for the built-in stories. @param {{ story: any }} props */
function StoryFace({ story }) {
  if (story.club?.logo) return <img src={story.club.logo.w400} alt="" />;
  if (story.club) return <span aria-hidden="true">{clubInitials(story.club.name)}</span>;
  const glyph =
    story.kind === 'today' || story.kind === 'weekend'
      ? icons.events
      : story.kind === 'tea'
        ? icons.gossip
        : icons.prompts;
  return (
    <span aria-hidden="true">
      <Icon icon={glyph} size={24} />
    </span>
  );
}

/** @param {any} story */
export const storyTitle = (story) =>
  story.club?.name ?? tx(`newFeed.story.${story.kind === 'tea' ? 'tea' : story.kind}`);

/**
 * The redesigned Feed (Phase 25, ADRs 0122–0128): stories, sticky tabs, one mixed list with
 * infinite scroll (and a button), "New posts", pull to refresh; a slim left rail and a sticky
 * right rail on wide screens.
 */
export function FeedV2Page() {
  const flags = useFlags();
  const gossipOn = useGossipEnabled();
  const profile = useMyProfile();
  const pending = profile.data?.profileState?.status === 'pending';
  const navigate = useNavigate();
  const highlights = useFeedHighlights();
  const [tab, setTab] = useState(
    /** @type {'for_you' | 'events' | 'clubs' | 'gossip'} */ ('for_you'),
  );
  const feed = useFeedV2(tab);
  const [eventId, setEventId] = useState(/** @type {string | null} */ (null));
  const [story, setStory] = useState(/** @type {any} */ (null));
  const [seen, setSeen] = useState(readSeen);
  const topRef = useRef(/** @type {HTMLDivElement | null} */ (null));

  const hasClubEvents =
    feed.items.some((i) => i.type === 'club_event') ||
    (highlights.data?.happeningToday ?? []).some((/** @type {any} */ i) => i.type === 'club_event');
  const tabs = useFeedTabs({
    gossip: gossipOn,
    events: flags['events.v1'] === true,
    hasClubEvents,
  });
  usePrefetchFeedTabs(tabs, feed.isSuccess);
  useEffect(() => {
    if (!tabs.includes(tab)) setTab('for_you');
  }, [tabs, tab]);

  const fresh = useNewPostsCheck(tab, feed.items[0]?.key);
  /** Switches tab; if the list was scrolled past the top, starts the new tab from the top. */
  const selectTab = useCallback((/** @type {typeof tab} */ id) => {
    const top = topRef.current;
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' });
    setTab(id);
  }, []);
  const refresh = useCallback(async () => {
    topRef.current?.scrollIntoView({ block: 'start' });
    await Promise.all([feed.refetch(), highlights.refetch()]);
  }, [feed, highlights]);
  const loadMore = useCallback(() => {
    if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
  }, [feed]);

  // Pull to refresh (touch): a downward pull from the very top reloads.
  const pull = useRef(/** @type {number | null} */ (null));
  const touch = useMemo(
    () => ({
      onTouchStart: (/** @type {import('react').TouchEvent} */ e) => {
        pull.current = globalThis.scrollY <= 0 ? (e.touches[0]?.clientY ?? null) : null;
      },
      onTouchEnd: (/** @type {import('react').TouchEvent} */ e) => {
        const start = pull.current;
        pull.current = null;
        const end = e.changedTouches[0]?.clientY;
        if (start !== null && end !== undefined && end - start > 80) void refresh();
      },
    }),
    [refresh],
  );

  /** @param {any} s */
  function openStory(s) {
    setStory(s);
    const next = new Map(seen);
    next.delete(s.id);
    next.set(s.id, s.latestAt);
    setSeen(next);
    writeSeen(next);
  }

  const stories = /** @type {any[]} */ (highlights.data?.stories ?? []);
  const emptyKey =
    tab === 'events'
      ? 'newFeed.empty.events'
      : tab === 'gossip'
        ? 'newFeed.empty.gossip'
        : 'newFeed.empty.body';

  return (
    <div className="w-f2-host">
      <div className="w-f2" {...touch}>
        <nav className="w-f2-left" aria-label={t('newFeed.left.label')}>
          <p className="w-f2-left__title" aria-hidden="true">
            {t('feed.title')}
          </p>
          <ul>
            <li>
              <Link to="/feed/saved">{t('newFeed.left.saved')}</Link>
            </li>
            {flags['events.v1'] === true ? (
              <li>
                <Link to="/events">{t('newFeed.left.events')}</Link>
              </li>
            ) : null}
            {gossipOn ? (
              <li>
                <Link to="/gossip">{t('newFeed.left.gossip')}</Link>
              </li>
            ) : null}
          </ul>
        </nav>

        <section className="w-f2-main" aria-labelledby="feed2-heading">
          <div ref={topRef} />
          <h1 id="feed2-heading" className="v-visually-hidden">
            {t('feed.title')}
          </h1>
          {stories.length > 0 ? (
            <StoriesRow label={t('newFeed.stories.label')}>
              {stories.map((s) => (
                <li key={s.id}>
                  <StoryRing
                    label={storyTitle(s)}
                    seen={seen.get(s.id) === s.latestAt}
                    onOpen={() => openStory(s)}
                  >
                    <StoryFace story={s} />
                  </StoryRing>
                </li>
              ))}
            </StoriesRow>
          ) : null}
          <Tabs
            label={t('newFeed.tabs.label')}
            value={tab}
            onChange={selectTab}
            sticky
            idPrefix="feed2-tab"
            tabs={tabs.map((id) => ({
              id,
              label: tx(`newFeed.tab.${id === 'for_you' ? 'forYou' : id}`),
            }))}
          />
          <NewPostsPill show={fresh} onClick={() => void refresh()} label={t('ui.feed.newPosts')} />
          <div
            id="feed2-tab-panel"
            role="tabpanel"
            aria-labelledby={`feed2-tab-${tab}`}
            className="w-f2-panel"
          >
            <button
              type="button"
              className="w-f2-refresh"
              aria-busy={feed.isRefetching || undefined}
              onClick={() => void refresh()}
            >
              {feed.isRefetching && !feed.isFetchingNextPage
                ? t('newFeed.refreshing')
                : t('newFeed.refresh')}
            </button>
            {feed.isLoading ? (
              <div aria-busy="true" aria-label={t('common.loading')}>
                <Skeleton height={320} />
                <Skeleton height={320} />
              </div>
            ) : null}
            {feed.isError ? (
              <EmptyState
                title={t('common.error')}
                action={
                  <button
                    type="button"
                    className="v-button v-button--primary"
                    onClick={() => void feed.refetch()}
                  >
                    <span className="v-button__label">{t('common.retry')}</span>
                  </button>
                }
              />
            ) : null}
            {feed.isSuccess && feed.items.length === 0 ? (
              <EmptyState
                art={<Illustration name="campus" className="w-empty-art" />}
                title={t('newFeed.empty.title')}
                body={tx(emptyKey)}
              />
            ) : null}
            <ul className="w-f2-list">
              {feed.items.map((item) => (
                <li key={item.key}>
                  <FeedItem item={item} pending={pending} onOpenEvent={setEventId} />
                </li>
              ))}
            </ul>
            <InfiniteScrollSentinel
              onVisible={loadMore}
              disabled={!feed.hasNextPage}
              loading={feed.isFetchingNextPage}
              label={t('newFeed.more')}
            />
            {feed.isSuccess && !feed.hasNextPage && feed.items.length > 0 ? (
              <p className="w-f2-end">{t('newFeed.end')}</p>
            ) : null}
          </div>
        </section>

        <aside className="w-f2-rail" aria-label={t('newFeed.rail.label')}>
          <RailSection title={t('newFeed.rail.today')}>
            {(highlights.data?.happeningToday ?? []).length === 0 ? (
              <p className="w-muted">{t('newFeed.rail.todayEmpty')}</p>
            ) : (
              <ul className="w-f2-rail__list">
                {(highlights.data?.happeningToday ?? []).map((/** @type {any} */ item) => (
                  <li key={item.key}>
                    {item.type === 'event' ? (
                      <button
                        type="button"
                        className="w-f2-link"
                        onClick={() => setEventId(item.event.eventId)}
                      >
                        <span aria-hidden="true">{item.event.emoji} </span>
                        {item.event.title}
                      </button>
                    ) : (
                      <Link to={`/feed/posts/${item.post.postId}`}>
                        {item.post.event?.title ?? item.post.club.name}
                      </Link>
                    )}
                    <span className="w-muted">
                      {' · '}
                      {new Date((item.event ?? item.post.event)?.startsAt).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </RailSection>
          {(highlights.data?.clubsToFollow ?? []).length > 0 ? (
            <RailSection title={t('newFeed.rail.clubs')}>
              <ul className="w-f2-rail__list">
                {(highlights.data?.clubsToFollow ?? []).map((/** @type {any} */ club) => (
                  <li key={club.clubId} className="w-f2-suggest">
                    <ClubLogo club={club} />
                    <span className="w-f2-suggest__text">
                      <Link to={`/clubs/${club.clubId}`}>{club.name}</Link>
                      <small className="w-muted">
                        {t('newFeed.rail.followers', { count: club.followerCount })}
                      </small>
                    </span>
                    <SuggestFollow club={club} pending={pending} />
                  </li>
                ))}
              </ul>
            </RailSection>
          ) : null}
          {gossipOn && (highlights.data?.trendingTea ?? []).length > 0 ? (
            <RailSection title={t('newFeed.rail.tea')}>
              <ul className="w-f2-rail__list">
                {(highlights.data?.trendingTea ?? []).map((/** @type {any} */ post) => (
                  <li key={post.id} className="w-f2-tea">
                    <span className="w-f2-chip">{post.nickname}</span> {post.body}
                  </li>
                ))}
              </ul>
            </RailSection>
          ) : null}
        </aside>

        {story ? (
          <Suspense fallback={null}>
            <StoryOverlay
              story={story}
              title={storyTitle(story)}
              pending={pending}
              onClose={() => setStory(null)}
              onOpenEvent={(id) => {
                setStory(null);
                setEventId(id);
              }}
            />
          </Suspense>
        ) : null}

        <Sheet
          open={eventId !== null}
          onClose={() => setEventId(null)}
          title={t('newFeed.event.sheet')}
        >
          {eventId ? (
            <Suspense fallback={<Skeleton height={240} />}>
              <EventDetail
                eventId={eventId}
                onBack={() => setEventId(null)}
                onManage={() => navigate('/events')}
                onEdit={() => navigate('/events')}
              />
            </Suspense>
          ) : null}
        </Sheet>
      </div>
    </div>
  );
}

/** @param {{ title: string, children: import('react').ReactNode }} props */
function RailSection({ title, children }) {
  return (
    <section className="w-f2-rail__section">
      <h2 className="w-f2-rail__title">{title}</h2>
      {children}
    </section>
  );
}

/** A follow button for a suggestion, with its own notice. @param {{ club: any, pending: boolean }} props */
function SuggestFollow({ club, pending }) {
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  return (
    <>
      <FollowButton club={club} following={false} locked={pending} onNotice={setNotice} />
      {notice ? (
        <p className="w-muted" role="status">
          {notice}
        </p>
      ) : null}
    </>
  );
}
