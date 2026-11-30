// @ts-check
import { useClub, useClubFeedEnabled, useClubPosts, useMuteClub } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Badge, Button, Card, EmptyState, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { ReportContentSheet } from '../../features/content-report/ReportContentSheet.jsx';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ClubLogo, PostCard, ShownLink } from '../../widgets/club-post/PostCard.jsx';

/** A club page: the club (never its posters), its events and updates, hide and report. @param {{ clubId: string }} props */
export function ClubScreen({ clubId }) {
  const { colors, space } = useTheme();
  const enabled = useClubFeedEnabled();
  const club = useClub(clubId);
  const [when, setWhen] = useState(/** @type {'upcoming' | 'past' | 'updates'} */ ('upcoming'));
  const posts = useClubPosts(clubId, when);
  const mute = useMuteClub();
  const [reporting, setReporting] = useState(false);
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (club.isLoading) return <Skeleton height={200} />;
  if (!club.data) return <EmptyState title={t('feed.notFound')} />;
  const c = club.data;
  const header = (
    <View style={{ gap: space[3], paddingBottom: space[3] }}>
      <Card>
        <View style={{ gap: space[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <ClubLogo club={c} />
            <View style={{ flex: 1 }}>
              <Text variant="h1">{c.name}</Text>
              <Text muted>{c.collegeName ?? 'Vouch'}</Text>
            </View>
            {c.official ? <Badge tone="accent">{t('feed.official')}</Badge> : null}
          </View>
          {c.about ? <Text>{c.about}</Text> : null}
          {c.instagram ? <ShownLink link={c.instagram} /> : null}
          {c.website ? <ShownLink link={c.website} /> : null}
          {c.official ? null : (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Button
                compact
                variant="secondary"
                title={c.muted ? t('feed.showClub') : t('feed.hideClub')}
                loading={mute.isPending}
                onPress={() => mute.mutate({ clubId: c.clubId, muted: !c.muted })}
              />
              <Button
                compact
                variant="ghost"
                title={t('feed.reportClub')}
                onPress={() => setReporting(true)}
              />
            </View>
          )}
        </View>
      </Card>
      <View style={{ flexDirection: 'row' }}>
        {
          /** @type {const} */ ([
            ['upcoming', 'club.tab.upcoming'],
            ['past', 'club.tab.past'],
            ['updates', 'club.tab.updates'],
          ]).map(([v, key]) => (
            <Choice key={v} label={t(key)} selected={when === v} onPress={() => setWhen(v)} />
          ))
        }
      </View>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        contentContainerStyle={{ padding: space[4], gap: space[3] }}
        data={posts.posts}
        keyExtractor={(post) => post.postId}
        ListHeaderComponent={header}
        renderItem={({ item }) => <PostCard post={item} showClub={false} />}
        onEndReached={() => {
          if (posts.hasNextPage) void posts.fetchNextPage();
        }}
        ListEmptyComponent={<Text muted>{posts.isLoading ? '' : t('club.empty')}</Text>}
      />
      {reporting ? (
        <ReportContentSheet
          open
          onClose={() => setReporting(false)}
          targetType="club"
          targetId={c.clubId}
        />
      ) : null}
    </View>
  );
}
