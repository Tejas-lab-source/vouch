// @ts-check
import {
  useClub,
  useClubFeedEnabled,
  useClubPosts,
  useClubsV1Enabled,
  useFeedV2Enabled,
  useFollowClub,
  useMuteClub,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Badge, Button, Card, EmptyState, Flag, Skeleton } from '@vouch/ui-web';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ReportContentModal } from '../../features/content-report/ReportContentModal.jsx';
import { ClubLogo, PostCard, ShownLink } from '../../widgets/club-post/PostCard.jsx';
import { ClubPageV1, ClubUnavailable, Failed } from './ClubPageV1.jsx';

const TABS = /** @type {const} */ ([
  ['upcoming', 'club.tab.upcoming'],
  ['past', 'club.tab.past'],
  ['updates', 'club.tab.updates'],
]);

/**
 * A club page: the club (never its posters), its events and updates, hide and report. Phase 26:
 * `/clubs/:clubId` takes an id or a slug; with `clubs.v1` on the page block is present and the
 * Phase 26 page renders.
 */
export function ClubPage() {
  const { clubId: ref = '' } = useParams();
  const enabled = useClubFeedEnabled();
  const v1 = useClubsV1Enabled();
  const club = useClub(ref);
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (club.isLoading) {
    return (
      <div role="status" aria-busy="true" aria-label={t('common.loading')}>
        <Skeleton height={200} />
      </div>
    );
  }
  // A missing or suspended club is a 404; anything else (offline, 5xx) can be retried.
  if (club.isError && /** @type {any} */ (club.error)?.code !== 'NOT_FOUND') {
    return <Failed retry={club.refetch} />;
  }
  if (!club.data) return v1 ? <ClubUnavailable /> : <EmptyState title={t('feed.notFound')} />;
  if (club.data.page) return <ClubPageV1 club={club.data} />;
  return <ClassicClubPage club={club.data} />;
}

/** The Phase 15B / 25 club page. @param {{ club: any }} props */
function ClassicClubPage({ club: c }) {
  const clubId = c.clubId;
  const [when, setWhen] = useState(/** @type {'upcoming' | 'past' | 'updates'} */ ('upcoming'));
  const posts = useClubPosts(clubId, when);
  const mute = useMuteClub();
  const follow = useFollowClub();
  const v2 = useFeedV2Enabled();
  const [reporting, setReporting] = useState(false);
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));

  return (
    <div className="w-page w-feed">
      <Card as="section" className="w-club">
        <header className="w-post__club">
          <ClubLogo club={c} />
          <div>
            <h1 className="w-title">{c.name}</h1>
            {c.official ? <Badge tone="accent">{t('feed.official')}</Badge> : null}
            <p className="w-muted">{c.collegeName ?? 'Vouch'}</p>
            {v2 ? (
              <p className="w-muted">{t('club.followers', { count: c.followerCount ?? 0 })}</p>
            ) : null}
          </div>
          {v2 && (!c.official || c.following) ? (
            <Button
              variant={c.following ? 'secondary' : 'primary'}
              aria-pressed={Boolean(c.following)}
              loading={follow.isPending}
              onClick={() =>
                follow.mutate(
                  { clubId: c.clubId, following: !c.following },
                  {
                    onError: (e) =>
                      setNotice(
                        /** @type {any} */ (e)?.code === 'PROFILE_INCOMPLETE'
                          ? t('club.followPending')
                          : t('common.error'),
                      ),
                  },
                )
              }
            >
              {c.following ? t('club.following') : t('club.follow')}
            </Button>
          ) : null}
        </header>
        {notice ? (
          <p role="status" className="w-muted">
            {notice}
          </p>
        ) : null}
        {c.about ? (
          <>
            <h2 className="w-subtitle">{t('club.about')}</h2>
            <p className="w-post__body">{c.about}</p>
          </>
        ) : null}
        {c.instagram || c.website ? (
          <ul className="w-post__links" aria-label={t('club.links')}>
            {c.instagram ? (
              <li>
                <ShownLink link={c.instagram} />
              </li>
            ) : null}
            {c.website ? (
              <li>
                <ShownLink link={c.website} />
              </li>
            ) : null}
          </ul>
        ) : null}
        {c.official ? null : (
          <div className="w-row">
            <Button
              variant="secondary"
              loading={mute.isPending}
              onClick={() => mute.mutate({ clubId: c.clubId, muted: !c.muted })}
            >
              {c.muted ? t('feed.showClub') : t('feed.hideClub')}
            </Button>
            <Button variant="ghost" icon={Flag} onClick={() => setReporting(true)}>
              {t('feed.reportClub')}
            </Button>
          </div>
        )}
      </Card>
      <div className="w-segmented" role="tablist">
        {TABS.map(([value, key]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={when === value}
            className={`w-segmented__item${when === value ? ' w-segmented__item--on' : ''}`}
            onClick={() => setWhen(value)}
          >
            {t(key)}
          </button>
        ))}
      </div>
      {posts.isSuccess && posts.posts.length === 0 ? (
        <p className="w-muted">{t('club.empty')}</p>
      ) : null}
      <div className="w-stack">
        {posts.posts.map((post) => (
          <PostCard key={post.postId} post={post} showClub={false} />
        ))}
      </div>
      {posts.hasNextPage ? (
        <Button variant="secondary" onClick={() => void posts.fetchNextPage()}>
          {t('feed.more')}
        </Button>
      ) : null}
      {reporting ? (
        <ReportContentModal
          open
          onClose={() => setReporting(false)}
          targetType="club"
          targetId={c.clubId}
        />
      ) : null}
    </div>
  );
}
