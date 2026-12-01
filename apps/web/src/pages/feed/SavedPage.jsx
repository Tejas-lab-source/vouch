// @ts-check
import { useClubFeedEnabled, useSavedEvents } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton } from '@vouch/ui-web';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';

/** Posts I marked Interested or saved. */
export function SavedPage() {
  const enabled = useClubFeedEnabled();
  const saved = useSavedEvents();
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  return (
    <div className="w-page w-feed">
      <h1 className="w-title">{t('feed.savedTitle')}</h1>
      {saved.isLoading ? <Skeleton height={160} /> : null}
      {saved.isSuccess && saved.posts.length === 0 ? (
        <EmptyState title={t('feed.savedTitle')} body={t('feed.savedEmpty')} />
      ) : null}
      <div className="w-stack">
        {saved.posts.map((post) => (
          <PostCard key={post.postId} post={post} />
        ))}
      </div>
      {saved.hasNextPage ? (
        <Button variant="secondary" onClick={() => void saved.fetchNextPage()}>
          {t('feed.more')}
        </Button>
      ) : null}
    </div>
  );
}
