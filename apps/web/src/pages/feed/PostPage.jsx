// @ts-check
import { useClubFeedEnabled, useFeedPost } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { EmptyState, Skeleton } from '@vouch/ui-web';
import { useParams } from 'react-router';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';

/** One post, opened from a shared link (`/feed/posts/:postId`). */
export function PostPage() {
  const { postId = '' } = useParams();
  const enabled = useClubFeedEnabled();
  const post = useFeedPost(postId);
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  return (
    <div className="w-page w-feed">
      {post.isLoading ? <Skeleton height={200} /> : null}
      {post.isError ? <EmptyState title={t('feed.notFound')} /> : null}
      {post.data ? <PostCard post={post.data} /> : null}
    </div>
  );
}
