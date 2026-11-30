// @ts-check
import { useClubFeedEnabled, useSavedEvents } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { EmptyState, useTheme } from '@vouch/ui-native';
import { FlatList } from 'react-native';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';

/** Posts I marked Interested or saved. */
export function SavedScreen() {
  const { colors, space } = useTheme();
  const enabled = useClubFeedEnabled();
  const saved = useSavedEvents();
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4], gap: space[3] }}
      data={saved.posts}
      keyExtractor={(post) => post.postId}
      renderItem={({ item }) => <PostCard post={item} />}
      onEndReached={() => {
        if (saved.hasNextPage) void saved.fetchNextPage();
      }}
      ListEmptyComponent={
        saved.isLoading ? undefined : (
          <EmptyState title={t('feed.savedTitle')} body={t('feed.savedEmpty')} />
        )
      }
    />
  );
}
