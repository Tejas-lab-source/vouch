// @ts-check
import {
  useClubCategories,
  useClubFeedEnabled,
  useFeed,
  useFeedV2Enabled,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, icons, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { PostCard } from '../../widgets/club-post/PostCard.jsx';
import { FeedV2Screen } from './FeedV2Screen.jsx';
import { CollegeChip } from '../../features/campus/CollegeChip.jsx';
import { CampusRow } from '../../widgets/campus-row/CampusRow.jsx';

/** The Feed tab: the Phase 25 redesign while feed.v2 is on, else the Phase 15B feed. */
export function FeedScreen() {
  return useFeedV2Enabled() ? <FeedV2Screen /> : <ClassicFeed />;
}

/** The Phase 15B feed: pinned, upcoming events, then updates, with filters. */
function ClassicFeed() {
  // Phase 26: the Phase 15B categories while clubs.v1 is off.
  const categories = useClubCategories();
  const { space } = useTheme();
  const router = useRouter();
  const enabled = useClubFeedEnabled();
  const [kind, setKind] = useState(/** @type {'all' | 'event' | 'update'} */ ('all'));
  const [scope, setScope] = useState(/** @type {'all' | 'college'} */ ('all'));
  const [category, setCategory] = useState('');
  const feed = useFeed({
    ...(kind === 'all' ? {} : { kind }),
    ...(category ? { category } : {}),
    scope,
  });
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  const posts = [...feed.pinned, ...feed.posts];
  const events = /** @type {any[]} */ (feed.events ?? []);

  const header = (
    <View style={{ gap: space[2], paddingBottom: space[3] }}>
      <Text muted>{t('feed.intro')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {
          /** @type {const} */ ([
            ['all', 'feed.filter.all'],
            ['event', 'feed.filter.events'],
            ['update', 'feed.filter.updates'],
          ]).map(([v, key]) => (
            <Choice key={v} label={t(key)} selected={kind === v} onPress={() => setKind(v)} />
          ))
        }
        {
          /** @type {const} */ ([
            ['all', 'feed.filter.everywhere'],
            ['college', 'feed.filter.myCollege'],
          ]).map(([v, key]) => (
            <Choice key={v} label={t(key)} selected={scope === v} onPress={() => setScope(v)} />
          ))
        }
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Choice
          label={t('feed.filter.anyCategory')}
          selected={!category}
          onPress={() => setCategory('')}
        />
        {categories.map(([v, key]) => (
          <Choice key={v} label={t(key)} selected={category === v} onPress={() => setCategory(v)} />
        ))}
      </ScrollView>
      {events.length > 0 ? (
        <View style={{ gap: space[2] }}>
          <Text variant="h2">{t('events.feed.title')}</Text>
          {events.map((e) => (
            <EventCard key={e.eventId} event={e} onOpen={() => router.push('/events')} />
          ))}
          <Button
            variant="ghost"
            title={t('events.feed.seeAll')}
            onPress={() => router.push('/events')}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScreenHeader
        title={t('feed.title')}
        below={
          <>
            <CollegeChip />
            <CampusRow />
          </>
        }
        right={
          <Button
            compact
            variant="ghost"
            title={t('feed.saved')}
            onPress={() => router.push('/feed/saved')}
          />
        }
      />
      {feed.isLoading ? (
        <View style={{ padding: space[4] }}>
          <Skeleton height={160} />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={{ padding: space[4], gap: space[3] }}
          data={posts}
          keyExtractor={(post) => post.postId}
          ListHeaderComponent={header}
          renderItem={({ item }) => <PostCard post={item} />}
          onEndReached={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
          }}
          refreshing={feed.isRefetching}
          onRefresh={() => void feed.refetch()}
          ListEmptyComponent={
            feed.isError ? (
              <EmptyState
                title={t('common.error')}
                action={<Button title={t('common.retry')} onPress={() => void feed.refetch()} />}
              />
            ) : (
              <EmptyState
                icon={icons.feed}
                title={t('feed.empty.title')}
                body={t('feed.empty.body')}
              />
            )
          }
        />
      )}
    </View>
  );
}
