// @ts-check
import { useClubFeedEnabled, useFeedPost } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { EmptyState, Skeleton, useTheme } from '@vouch/ui-native';
import { ScrollView } from 'react-native';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';

/** One post, opened from a shared link. @param {{ postId: string }} props */
export function PostScreen({ postId }) {
  const { colors, space } = useTheme();
  const enabled = useClubFeedEnabled();
  const post = useFeedPost(postId);
  if (!enabled || post.isError) return <EmptyState title={t('feed.notFound')} />;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4] }}
    >
      {post.data ? <PostCard post={post.data} /> : <Skeleton height={200} />}
    </ScrollView>
  );
}
