// @ts-check
import { clubInitials } from '@vouch/domain';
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
  Button,
  EmptyState,
  FeedTabs,
  Icon,
  IconButton,
  NewPostsPill,
  Sheet,
  Skeleton,
  StoriesRow,
  StoryRing,
  Text,
  icons,
  useTheme,
  X,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, ScrollView, View } from 'react-native';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { securePrefs } from '../../shared/lib/prefs.js';
import { CampusIllustration } from '../../shared/ui/Illustration.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { FeedItem } from '../../widgets/club-post/FeedCards.jsx';
import { CollegeChip } from '../../features/campus/CollegeChip.jsx';

/** Which stories were opened (story id → its latest item time): device-only, never sent. */
const SEEN_KEY = 'vouch.feed.storiesSeen';

/** @param {any} story */
export const storyTitle = (story) =>
  story.club?.name ?? tx(`newFeed.story.${story.kind === 'tea' ? 'tea' : story.kind}`);

/** @param {{ story: any }} props */
function StoryFace({ story }) {
  if (story.club) return <Text weight={700}>{clubInitials(story.club.name)}</Text>;
  const glyph =
    story.kind === 'today' || story.kind === 'weekend'
      ? icons.events
      : story.kind === 'tea'
        ? icons.gossip
        : icons.prompts;
  return <Icon icon={glyph} size={24} />;
}

/**
 * A full-screen story: one feed item per frame, with Previous / Next and Close (no auto-advance
 * on mobile, so screen readers and slow readers keep control).
 * @param {{ story: any, pending: boolean, onClose: () => void, onOpenEvent: (id: string) => void }} props
 */
function StoryModal({ story, pending, onClose, onOpenEvent }) {
  const { colors, space } = useTheme();
  const [index, setIndex] = useState(0);
  const item = story.items.at(index);
  const last = index >= story.items.length - 1;
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} aria-label={storyTitle(story)}>
      <View
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: colors.background, padding: space[4], gap: space[3] }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Text variant="h2" style={{ flex: 1 }}>
            {storyTitle(story)}
          </Text>
          <Text muted>{t('ui.story.position', { n: index + 1, total: story.items.length })}</Text>
          <IconButton icon={X} label={t('ui.story.close')} onPress={onClose} />
        </View>
        <ScrollView style={{ flex: 1 }}>
          {item ? <FeedItem item={item} pending={pending} onOpenEvent={onOpenEvent} /> : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Button
            variant="ghost"
            title={t('ui.story.prev')}
            disabled={index === 0}
            onPress={() => setIndex((i) => Math.max(0, i - 1))}
          />
          <Button
            title={last ? t('ui.story.close') : t('ui.story.next')}
            onPress={() => (last ? onClose() : setIndex((i) => i + 1))}
          />
        </View>
      </View>
    </Modal>
  );
}

/**
 * The redesigned Feed on mobile (Phase 25, flag feed.v2): stories, tabs, one mixed list in a
 * FlatList with pull to refresh and "New posts", the event sheet with the existing join flow.
 */
export function FeedV2Screen() {
  const { space } = useTheme();
  const router = useRouter();
  const flags = useFlags();
  const gossipOn = useGossipEnabled();
  const profile = useMyProfile();
  const pending = profile.data?.profileState?.status === 'pending';
  const highlights = useFeedHighlights();
  const [tab, setTab] = useState(
    /** @type {'for_you' | 'events' | 'clubs' | 'gossip'} */ ('for_you'),
  );
  const feed = useFeedV2(tab);
  const [eventId, setEventId] = useState(/** @type {string | null} */ (null));
  const [story, setStory] = useState(/** @type {any} */ (null));
  const [seen, setSeen] = useState(/** @type {Record<string, string>} */ ({}));
  const list = useRef(/** @type {FlatList<any> | null} */ (null));

  useEffect(() => {
    let live = true;
    securePrefs
      .get(SEEN_KEY)
      .then((raw) => {
        if (live && raw) setSeen(JSON.parse(raw));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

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

  const refresh = useCallback(async () => {
    list.current?.scrollToOffset({ offset: 0, animated: true });
    await Promise.all([feed.refetch(), highlights.refetch()]);
  }, [feed, highlights]);

  /** @param {any} s */
  function openStory(s) {
    setStory(s);
    const next = Object.fromEntries(
      [...Object.entries(seen).filter(([id]) => id !== s.id), [s.id, s.latestAt]].slice(-100),
    );
    setSeen(next);
    void securePrefs.set(SEEN_KEY, JSON.stringify(next)).catch(() => {});
  }

  const stories = /** @type {any[]} */ (highlights.data?.stories ?? []);
  const emptyKey =
    tab === 'events'
      ? 'newFeed.empty.events'
      : tab === 'gossip'
        ? 'newFeed.empty.gossip'
        : 'newFeed.empty.body';

  const header = (
    <View style={{ gap: space[2] }}>
      {stories.length > 0 ? (
        <StoriesRow label={t('newFeed.stories.label')}>
          {stories.map((s) => (
            <StoryRing
              key={s.id}
              label={storyTitle(s)}
              seen={seen[s.id] === s.latestAt}
              onOpen={() => openStory(s)}
            >
              <StoryFace story={s} />
            </StoryRing>
          ))}
        </StoriesRow>
      ) : null}
      <FeedTabs
        label={t('newFeed.tabs.label')}
        value={tab}
        onChange={(id) => {
          list.current?.scrollToOffset({ offset: 0, animated: false });
          setTab(/** @type {any} */ (id));
        }}
        tabs={tabs.map((id) => ({
          id,
          label: tx(`newFeed.tab.${id === 'for_you' ? 'forYou' : id}`),
        }))}
      />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <ScreenHeader
        title={t('feed.title')}
        below={<CollegeChip />}
        right={
          <Button
            compact
            variant="ghost"
            title={t('feed.saved')}
            onPress={() => router.push('/feed/saved')}
          />
        }
      />
      <NewPostsPill show={fresh} onPress={() => void refresh()} />
      {feed.isLoading ? (
        <View style={{ padding: space[4], gap: space[3] }}>
          {header}
          <Skeleton height={320} />
        </View>
      ) : (
        <FlatList
          ref={list}
          contentContainerStyle={{ paddingHorizontal: space[4], paddingBottom: space[7] }}
          data={feed.items}
          keyExtractor={(item) => item.key}
          ListHeaderComponent={header}
          stickyHeaderIndices={[0]}
          renderItem={({ item }) => (
            <FeedItem item={item} pending={pending} onOpenEvent={setEventId} />
          )}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
          }}
          refreshing={feed.isRefetching && !feed.isFetchingNextPage}
          onRefresh={() => void refresh()}
          ListFooterComponent={
            feed.hasNextPage ? (
              <Button
                variant="ghost"
                title={t('newFeed.more')}
                loading={feed.isFetchingNextPage}
                onPress={() => void feed.fetchNextPage()}
              />
            ) : feed.items.length > 0 ? (
              <Text muted style={{ textAlign: 'center', padding: space[4] }}>
                {t('newFeed.end')}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            feed.isError ? (
              <EmptyState
                title={t('common.error')}
                action={<Button title={t('common.retry')} onPress={() => void feed.refetch()} />}
              />
            ) : (
              <EmptyState
                art={<CampusIllustration />}
                title={t('newFeed.empty.title')}
                body={tx(emptyKey)}
              />
            )
          }
        />
      )}
      {story ? (
        <StoryModal
          story={story}
          pending={pending}
          onClose={() => setStory(null)}
          onOpenEvent={(id) => {
            setStory(null);
            setEventId(id);
          }}
        />
      ) : null}
      <Sheet
        open={eventId !== null}
        onClose={() => setEventId(null)}
        title={t('newFeed.event.sheet')}
      >
        {eventId ? (
          <ScrollView style={{ maxHeight: 560 }}>
            <EventDetail
              eventId={eventId}
              onBack={() => setEventId(null)}
              onManage={() => router.push('/events')}
              onEdit={() => router.push('/events')}
            />
          </ScrollView>
        ) : null}
      </Sheet>
    </View>
  );
}
