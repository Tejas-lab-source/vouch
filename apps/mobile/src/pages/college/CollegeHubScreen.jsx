// @ts-check
import {
  gossipErrorKind,
  useClubsV1Enabled,
  useCollegeClubs,
  useEventList,
  useFlags,
  useGossipName,
  useGossipPosts,
  useMyCampus,
  useSetCampus,
  visibleHubTabs,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import {
  Button,
  Card,
  EmptyState,
  FeedTabs,
  Skeleton,
  Text,
  Toast,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { CampusChoices } from '../../features/campus/CampusChoices.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { ClubDirectory } from '../../widgets/club-post/ClubDirectory.jsx';
import { ClubLogo } from '../../widgets/club-post/PostCard.jsx';

function Loading() {
  return (
    <View accessibilityRole="progressbar">
      <Skeleton height={96} />
      <Skeleton height={96} />
    </View>
  );
}

/** The campus picker, shown on every tab until a campus is set. @param {{ context: any, tabLabel: string }} props */
function PickCampus({ context, tabLabel }) {
  const save = useSetCampus();
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  return (
    <Card>
      <Text variant="h2">{t('campus.picker.title')}</Text>
      <Text>{t('college.hub.pickCampus', { campusTab: tabLabel })}</Text>
      <CampusChoices
        campuses={context.campuses}
        value={choice}
        onChange={setChoice}
        label={t('campus.picker.title')}
      />
      {save.isError ? <Toast message={t('common.error')} tone="error" /> : null}
      <Button
        title={t('campus.picker.save')}
        disabled={!choice}
        loading={save.isPending}
        onPress={() => choice && save.mutate({ campusId: choice })}
      />
    </Card>
  );
}

/** Clubs of my college: the Phase 26 directory with `clubs.v1` on, else the plain list. */
function ClubsTab() {
  return useClubsV1Enabled() ? <ClubDirectory /> : <ClubsList />;
}

function ClubsList() {
  const router = useRouter();
  const { space, minTouchTarget } = useTheme();
  const clubs = useCollegeClubs('');
  if (clubs.isPending) return <Loading />;
  if (clubs.isError) return <EmptyState title={t('college.hub.error')} />;
  if (clubs.data.length === 0) return <EmptyState title={t('college.hub.clubs.empty')} />;
  return (
    <View style={{ gap: space[2] }}>
      {clubs.data.map((/** @type {any} */ c) => (
        <Card key={c.clubId}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={c.name}
            onPress={() => router.push(`/clubs/${c.clubId}`)}
            style={{
              minHeight: minTouchTarget,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[2],
            }}
          >
            <ClubLogo club={c} />
            <Text weight={600}>{c.name}</Text>
          </Pressable>
        </Card>
      ))}
    </View>
  );
}

function EventsTab() {
  const router = useRouter();
  const { space } = useTheme();
  const list = useEventList({ myCampusOnly: true });
  if (list.isPending) return <Loading />;
  if (list.isError) return <EmptyState title={t('college.hub.error')} />;
  const items = list.data?.items ?? [];
  return (
    <View style={{ gap: space[2] }}>
      {items.length === 0 ? (
        <EmptyState title={t('college.hub.events.empty')} />
      ) : (
        items.map((/** @type {any} */ e) => (
          <EventCard key={e.eventId} event={e} onOpen={() => router.push('/events')} />
        ))
      )}
      <Button
        variant="secondary"
        title={t('college.hub.events.all')}
        onPress={() => router.push('/events')}
      />
    </View>
  );
}

function GossipTab() {
  const router = useRouter();
  const { space } = useTheme();
  const name = useGossipName();
  const feed = useGossipPosts({ campus: 'mine' });
  if (feed.isPending) return <Loading />;
  if (feed.isError) {
    const consent = gossipErrorKind(feed.error) === 'consent';
    return (
      <View style={{ gap: space[2] }}>
        <EmptyState
          title={consent ? t('college.hub.gossip.consent', { name }) : t('college.hub.error')}
        />
        <Button
          variant="secondary"
          title={t('college.hub.gossip.open', { name })}
          onPress={() => router.push('/gossip')}
        />
      </View>
    );
  }
  if (feed.posts.length === 0) return <EmptyState title={t('college.hub.gossip.empty')} />;
  return (
    <View style={{ gap: space[2] }}>
      {feed.posts.map((/** @type {any} */ p) => (
        <Card key={p.id}>
          <Text variant="label">{p.nickname}</Text>
          <Text>{p.body}</Text>
        </Card>
      ))}
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          title={t('college.hub.loadMore')}
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}

/** Search preset to my college (owner decision O7). @param {{ context: any }} props */
function PeopleTab({ context }) {
  const router = useRouter();
  const college = context.college.shortName ?? context.college.name;
  return (
    <Card>
      <Text>{t('college.hub.people.body', { college })}</Text>
      <Button
        title={t('college.hub.people.open', { college })}
        onPress={() =>
          router.push({ pathname: '/search', params: { college: context.college.id } })
        }
      />
    </Card>
  );
}

/**
 * The College Hub (Phase 26, stage B), opened from the "Your College" chip. Tabs for Clubs,
 * Events, Gossip and People, each only while its flag is on. Until the student picks a campus,
 * every tab shows the campus picker instead of data.
 */
export function CollegeHubScreen() {
  const { space } = useTheme();
  const flags = useFlags();
  const tabs = visibleHubTabs(flags);
  const campus = useMyCampus({ enabled: tabs.length > 0 });
  const [chosen, setChosen] = useState(/** @type {string | null} */ (null));
  if (flags['college_hub.v1'] !== true) return <EmptyState title={t('college.hub.disabled')} />;
  if (campus.isPending) return <Loading />;
  if (campus.isError) {
    return (
      <View style={{ padding: space[4], gap: space[2] }}>
        <EmptyState title={t('college.hub.error')} />
        <Button
          variant="secondary"
          title={t('college.hub.retry')}
          onPress={() => void campus.refetch()}
        />
      </View>
    );
  }
  const context = campus.data;
  const active = tabs.find((tab) => tab.id === chosen) ?? tabs.at(0);
  if (!active) return <EmptyState title={t('college.hub.noTabs')} />;
  const tabLabel = tx(active.labelKey);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: space[4] }}>
        <Text variant="h2">🎓 {context.label}</Text>
      </View>
      <FeedTabs
        label={t('college.hub.tabs.label')}
        value={active.id}
        tabs={tabs.map((tab) => ({ id: tab.id, label: tx(tab.labelKey) }))}
        onChange={setChosen}
      />
      <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3] }}>
        {context.needsCampus ? (
          <PickCampus context={context} tabLabel={tabLabel} />
        ) : active.id === 'clubs' ? (
          <ClubsTab />
        ) : active.id === 'events' ? (
          <EventsTab />
        ) : active.id === 'gossip' ? (
          <GossipTab />
        ) : (
          <PeopleTab context={context} />
        )}
      </ScrollView>
    </View>
  );
}
