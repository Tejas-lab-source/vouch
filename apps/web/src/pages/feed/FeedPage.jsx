// @ts-check
import {
  useClubCategories,
  useClubFeedEnabled,
  useFeed,
  useFeedV2Enabled,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, icons, Skeleton } from '@vouch/ui-web';
import { Fragment, lazy, Suspense, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { GossipCard } from '../../widgets/gossip/GossipCard.jsx';
import { CampusRow } from '../../widgets/app-shell/CampusRow.jsx';

/**
 * A row of toggle buttons for one filter.
 * @template {string} V
 * @param {{ label: string, value: V, options: readonly (readonly [V, string])[], onChange: (v: V) => void }} props
 */
function Segmented({ label, value, options, onChange }) {
  return (
    <div className="w-segmented" role="group" aria-label={label}>
      {options.map(([v, key]) => (
        <button
          key={v}
          type="button"
          className={`w-segmented__item${v === value ? ' w-segmented__item--on' : ''}`}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {t(/** @type {any} */ (key))}
        </button>
      ))}
    </div>
  );
}

// Phase 25: the redesigned feed (flag `feed.v2`), its own chunk with its strings.
const FeedV2Page = lazy(async () => {
  const [module] = await Promise.all([import('./FeedV2Page.jsx'), import('@vouch/i18n/feed')]);
  return { default: module.FeedV2Page };
});

/**
 * The Feed tab: the Campus row on phones, then the redesigned feed when `feed.v2` is on, else
 * the Phase 15B feed.
 */
export function FeedPage() {
  const v2 = useFeedV2Enabled();
  return (
    <>
      <CampusRow />
      {v2 ? (
        <Suspense fallback={<Skeleton height={320} />}>
          <FeedV2Page />
        </Suspense>
      ) : (
        <ClassicFeed />
      )}
    </>
  );
}

/** The Phase 15B feed: pinned, upcoming events, then updates, with filters. */
function ClassicFeed() {
  // Phase 26: the Phase 15B categories while clubs.v1 is off.
  const categories = useClubCategories();
  const enabled = useClubFeedEnabled();
  const [kind, setKind] = useState(/** @type {'all' | 'event' | 'update'} */ ('all'));
  const [scope, setScope] = useState(/** @type {'all' | 'college'} */ ('all'));
  const [category, setCategory] = useState('');
  const feed = useFeed({
    ...(kind === 'all' ? {} : { kind }),
    ...(category ? { category } : {}),
    scope,
  });
  const gossip = /** @type {any[]} */ (feed.gossip ?? []);
  const events = /** @type {any[]} */ (feed.events ?? []);
  const navigate = useNavigate();
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;

  return (
    <div className="w-page w-feed">
      <h1 className="w-title">{t('feed.title')}</h1>
      <p className="w-muted">{t('feed.intro')}</p>
      <div className="w-feed__filters">
        <Segmented
          label={t('feed.filter.label')}
          value={kind}
          onChange={setKind}
          options={[
            ['all', 'feed.filter.all'],
            ['event', 'feed.filter.events'],
            ['update', 'feed.filter.updates'],
          ]}
        />
        <Segmented
          label={t('feed.filter.label')}
          value={scope}
          onChange={setScope}
          options={[
            ['all', 'feed.filter.everywhere'],
            ['college', 'feed.filter.myCollege'],
          ]}
        />
        <label className="v-field w-feed__category">
          <span className="v-field__label">{t('feed.filter.category')}</span>
          <select
            className="v-input"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{t('feed.filter.anyCategory')}</option>
            {categories.map(([value, key]) => (
              <option key={value} value={value}>
                {t(key)}
              </option>
            ))}
          </select>
        </label>
        <Link to="/feed/saved" className="w-header__link">
          {t('feed.saved')}
        </Link>
      </div>
      {feed.isLoading ? (
        <div aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton height={160} />
          <Skeleton height={160} />
        </div>
      ) : null}
      {feed.isError ? (
        <EmptyState
          title={t('common.error')}
          action={<Button onClick={() => void feed.refetch()}>{t('common.retry')}</Button>}
        />
      ) : null}
      {feed.isSuccess &&
      feed.pinned.length === 0 &&
      feed.posts.length === 0 &&
      gossip.length === 0 ? (
        <EmptyState icon={icons.feed} title={t('feed.empty.title')} body={t('feed.empty.body')} />
      ) : null}
      {events.length > 0 ? (
        <section aria-label={t('events.feed.title')} className="w-stack">
          <h2 className="w-subtitle">{t('events.feed.title')}</h2>
          <ul className="w-list">
            {events.map((e) => (
              <EventCard key={e.eventId} event={e} onOpen={() => navigate('/events')} />
            ))}
          </ul>
          <Link to="/events">{t('events.feed.seeAll')}</Link>
        </section>
      ) : null}
      {feed.pinned.length > 0 ? (
        <section aria-label={t('feed.pinned')} className="w-stack">
          {feed.pinned.map((/** @type {any} */ post) => (
            <PostCard key={post.postId} post={post} />
          ))}
        </section>
      ) : null}
      <section className="w-stack" aria-label={t('feed.title')}>
        {feed.posts.map((post, index) => (
          <Fragment key={post.postId}>
            <PostCard post={post} />
            {/* Approved Gossip posts (a delayed, capped few) sit after the first club posts. */}
            {index === 1 ? gossip.map((g) => <GossipCard key={g.id} post={g} compact />) : null}
          </Fragment>
        ))}
        {feed.posts.length < 2
          ? gossip.map((g) => <GossipCard key={g.id} post={g} compact />)
          : null}
      </section>
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          loading={feed.isFetchingNextPage}
          onClick={() => void feed.fetchNextPage()}
        >
          {t('feed.more')}
        </Button>
      ) : null}
    </div>
  );
}
