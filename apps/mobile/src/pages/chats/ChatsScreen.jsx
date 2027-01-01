// @ts-check
import { BioNudge } from '../../features/bio-nudge/BioNudge.jsx';
import { NewMatches } from '../../features/new-matches/NewMatches.jsx';
import { SafetyNotices } from '../../features/safety-notices/SafetyNotices.jsx';
import { relativeTime } from '@vouch/domain';
import { useConversations, useFlags } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  icons,
  ListItem,
  Skeleton,
  Text,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { FlatList, View } from 'react-native';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';
import { GraduationBanner } from '../../widgets/graduation-banner/GraduationBanner.jsx';

/** The conversation list: last message, unread count, newest first. */
export function ChatsScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const list = useConversations();
  // Phase 33 (Stage 4): with the three tabs, new matches sit at the top of Chats.
  const simpleNav = useFlags()['nav.simple.v1'] === true;
  const top = (
    <>
      <ScreenHeader title={t('chats.title')} />
      <GraduationBanner />
      <SafetyNotices />
      <BioNudge hasMatch={(list.conversations?.length ?? 0) > 0} />
      {simpleNav ? <NewMatches /> : null}
    </>
  );
  if (list.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        {top}
        <View style={{ padding: space[4] }}>
          <Skeleton height={64} />
        </View>
      </View>
    );
  }
  if (list.isError) {
    return (
      <EmptyState
        title={t('common.error')}
        action={<Button title={t('common.retry')} onPress={() => void list.refetch()} />}
      />
    );
  }
  const now = new Date();
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      {top}
      <FlatList
        style={{ backgroundColor: 'transparent' }}
        contentContainerStyle={{ padding: space[3], paddingTop: 0 }}
        data={list.conversations}
        keyExtractor={(c) => c.conversationId}
        ListEmptyComponent={
          <EmptyState
            icon={icons.chats}
            title={t('chats.empty.title')}
            body={t('chats.empty.body')}
          />
        }
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        renderItem={({ item: c }) => {
          const unread = list.unread(c);
          const last = c.lastMessage;
          const preview = !last
            ? t('chats.noMessages')
            : last.senderId === list.me
              ? t('chats.you', { body: last.body })
              : last.body;
          return (
            <ListItem
              title={c.user.name}
              subtitle={preview}
              accessibilityLabel={[
                c.user.name,
                preview,
                last ? relativeTime(new Date(last.createdAt), now) : null,
                unread > 0 ? (unread > 99 ? '99+' : String(unread)) : null,
              ]
                .filter(Boolean)
                .join(', ')}
              leading={
                <Avatar
                  uri={c.user.photos.at(0)?.w400 ?? null}
                  alt=""
                  name={c.user.name}
                  size={52}
                />
              }
              trailing={
                <View style={{ alignItems: 'flex-end', gap: space[1] }}>
                  {last ? (
                    <Text variant="caption" muted>
                      {relativeTime(new Date(last.createdAt), now)}
                    </Text>
                  ) : null}
                  {unread > 0 ? (
                    <Badge tone="accent" label={t('chats.unread', { count: unread })}>
                      {unread > 99 ? '99+' : String(unread)}
                    </Badge>
                  ) : null}
                </View>
              }
              onPress={() => router.push(`/chat/${c.conversationId}`)}
            />
          );
        }}
      />
    </View>
  );
}
