// @ts-check
import {
  handoverCandidates,
  useClubEvents,
  useClubHandover,
  clubCategoryKey,
  clubPageRights,
  clubPageTabs,
  useClubMemberActions,
  useClubMembers,
  useClubPosts,
  useClubTeam,
  useFollowClub,
  useMuteClub,
  usePinClubPost,
  useSetClubNotify,
  useUpdateClubPage,
  useClubPageUpload,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  Input,
  Skeleton,
  Text,
  icons,
  useTheme,
} from '@vouch/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { ClaimClubForm } from '../../features/club-claim/ClaimClubForm.jsx';
import { ReportContentSheet } from '../../features/content-report/ReportContentSheet.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { EventForm } from '../../features/events/EventForm.jsx';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ClubLogo, PostCard, ShownLink } from '../../widgets/club-post/PostCard.jsx';

/** @param {string} iso */
const dateOf = (iso) => new Date(iso).toLocaleDateString();

const TAB_KEYS = /** @type {Map<string, any>} */ (
  new Map([
    ['posts', 'clubs.page.tab.posts'],
    ['events', 'clubs.page.tab.events'],
    ['team', 'clubs.page.tab.team'],
    ['about', 'clubs.page.tab.about'],
    ['manage', 'clubs.page.tab.manage'],
  ])
);

/** @param {unknown} error */
const membersError = (error) =>
  /** @type {any} */ (error)?.code === 'CLUB_POSTERS_FULL'
    ? t('clubs.members.full')
    : /** @type {any} */ (error)?.code === 'CONFLICT'
      ? t('clubs.members.lastAdmin')
      : t('common.error');

/** A busy region for a tab that is loading. */
export function Loading() {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t('common.loading')}>
      <Skeleton height={72} />
    </View>
  );
}

/** A failed load with a retry button. @param {{ retry: () => unknown }} props */
export function Failed({ retry }) {
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="alert">{t('common.error')}</Text>
      <Button variant="secondary" title={t('common.retry')} onPress={() => void retry()} />
    </View>
  );
}

/** @param {{ club: any, when: 'posts' | 'upcoming' | 'past', canPin?: boolean }} props */
function PostsList({ club, when, canPin = false }) {
  const { space } = useTheme();
  const posts = useClubPosts(club.clubId, /** @type {any} */ (when));
  const pin = usePinClubPost();
  if (posts.isPending) return <Loading />;
  if (posts.isError) return <Failed retry={posts.refetch} />;
  return (
    <View style={{ gap: space[3] }}>
      {posts.isSuccess && posts.posts.length === 0 ? <Text muted>{t('club.empty')}</Text> : null}
      {posts.posts.map((post) => (
        <View key={post.postId} style={{ gap: space[1] }}>
          {post.announcement ? <Badge tone="accent">{t('clubs.page.announcement')}</Badge> : null}
          <PostCard post={post} showClub={false} />
          {canPin ? (
            <Button
              compact
              variant="ghost"
              title={post.pinned ? t('clubs.page.unpin') : t('clubs.page.pin')}
              loading={pin.isPending}
              onPress={() =>
                pin.mutate({ clubId: club.clubId, postId: post.postId, pinned: !post.pinned })
              }
            />
          ) : null}
        </View>
      ))}
      {posts.hasNextPage ? (
        <Button
          variant="secondary"
          title={t('feed.more')}
          onPress={() => void posts.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}

/** First name, title and a verified badge (owner decision O5). @param {{ club: any }} props */
function TeamTab({ club }) {
  const { space } = useTheme();
  const team = useClubTeam(club.clubId);
  if (team.isError) return <Failed retry={team.refetch} />;
  if (!team.data) return <Loading />;
  const { heads, editors, faculty } = /** @type {any} */ (team.data);
  if (heads.length + editors.length === 0 && !faculty) {
    return <Text muted>{t('clubs.page.team.empty')}</Text>;
  }
  /** @param {string} title @param {any[]} people */
  const group = (title, people) =>
    people.length > 0 ? (
      <View style={{ gap: space[1] }}>
        <Text variant="h2">{title}</Text>
        {people.map((m, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Text weight={600}>{m.firstName}</Text>
            {m.title ? <Text muted>{m.title}</Text> : null}
            <Badge tone="accent">{t('clubs.page.team.verified')}</Badge>
          </View>
        ))}
      </View>
    ) : null;
  return (
    <View style={{ gap: space[3] }}>
      {group(t('clubs.page.team.heads'), heads)}
      {group(t('clubs.page.team.editors'), editors)}
      {faculty ? (
        <View style={{ gap: space[1] }}>
          <Text variant="h2">{t('clubs.page.team.faculty')}</Text>
          <Text>
            {faculty.name}
            {faculty.department ? ` · ${faculty.department}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** @param {{ club: any }} props */
function AboutTab({ club }) {
  const { space } = useTheme();
  const page = club.page;
  return (
    <View style={{ gap: space[2] }}>
      {club.about ? <Text>{club.about}</Text> : null}
      {page.foundedYear ? (
        <Text muted>{t('clubs.page.about.founded', { year: page.foundedYear })}</Text>
      ) : null}
      <Text>
        {page.recruiting ? t('clubs.page.about.recruiting') : t('clubs.page.about.notRecruiting')}
      </Text>
      {page.howToJoin ? (
        <>
          <Text variant="h2">{t('clubs.page.about.howToJoin')}</Text>
          <Text>{page.howToJoin}</Text>
        </>
      ) : null}
      {club.instagram ? <ShownLink link={club.instagram} /> : null}
      {club.website ? <ShownLink link={club.website} /> : null}
    </View>
  );
}

/** The i18n key for a failed page image. @param {unknown} error */
const imageError = (error) => {
  const code = /** @type {any} */ (error)?.code;
  if (code === 'cover_too_large' || code === 'FILE_TOO_LARGE') return 'clubs.page.images.tooLarge';
  if (code === 'cover_shape') return 'clubs.page.images.shape';
  return /** @type {any} */ (error)?.message?.includes?.('wide banner')
    ? 'clubs.page.images.shape'
    : 'clubs.page.images.failed';
};

/**
 * Phase 26 follow-up: a new logo or cover (every club admin). It is uploaded, checked like a club
 * logo and shown once it passes; the page keeps the old one (or the placeholder) meanwhile.
 * @param {{ club: any }} props
 */
function PageImages({ club }) {
  const { space } = useTheme();
  const upload = useClubPageUpload(club.clubId);
  const update = useUpdateClubPage();
  const [status, setStatus] = useState(/** @type {string | null} */ (null));
  const pending = club.page.pendingImages ?? { logo: false, cover: false };
  const busy = upload.isPending || update.isPending;

  /** @param {'logo' | 'cover'} kind */
  const choose = async (kind) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      exif: false,
      quality: 1,
    });
    const asset = result.canceled ? null : (result.assets[0] ?? null);
    if (!asset) return;
    setStatus('clubs.page.images.uploading');
    try {
      const uploadId = await upload.mutateAsync({
        purpose: kind === 'logo' ? 'club_logo' : 'club_cover',
        file: asset,
      });
      const view = await update.mutateAsync({
        clubId: club.clubId,
        details: kind === 'logo' ? { logoUploadId: uploadId } : { coverUploadId: uploadId },
      });
      setStatus(
        /** @type {any} */ (view)?.page?.pendingImages?.[kind === 'logo' ? 'logo' : 'cover']
          ? 'clubs.page.images.waiting'
          : 'clubs.page.images.saved',
      );
    } catch (error) {
      setStatus(imageError(error));
    }
  };

  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubs.page.images.title')}</Text>
        <Text muted>{t('clubs.page.images.help')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <ClubLogo club={club} />
          <Button
            variant="secondary"
            disabled={busy}
            title={t('clubs.page.images.logoPick')}
            onPress={() => void choose('logo')}
          />
        </View>
        {pending.logo ? <Text muted>{t('clubs.page.images.waiting')}</Text> : null}
        <Text weight={600}>{t('clubs.page.images.cover')}</Text>
        <Text muted>{t('clubs.page.images.coverHelp')}</Text>
        <Button
          variant="secondary"
          disabled={busy}
          title={t('clubs.page.images.coverPick')}
          onPress={() => void choose('cover')}
        />
        {club.page.cover || pending.cover ? (
          <Button
            variant="secondary"
            disabled={busy}
            title={t('clubs.page.images.coverRemove')}
            onPress={() =>
              update.mutate(
                { clubId: club.clubId, details: { coverUploadId: null } },
                {
                  onSuccess: () => setStatus('clubs.page.images.saved'),
                  onError: (error) => setStatus(imageError(error)),
                },
              )
            }
          />
        ) : null}
        {pending.cover ? <Text muted>{t('clubs.page.images.waiting')}</Text> : null}
        {status ? <Text accessibilityLiveRegion="polite">{tx(status)}</Text> : null}
      </View>
    </Card>
  );
}

/** Page details (club admins). @param {{ club: any }} props */
function PageForm({ club }) {
  const { space } = useTheme();
  const update = useUpdateClubPage();
  const [about, setAbout] = useState(club.about ?? '');
  const [howToJoin, setHowToJoin] = useState(club.page.howToJoin ?? '');
  const [founded, setFounded] = useState(
    club.page.foundedYear ? String(club.page.foundedYear) : '',
  );
  const [instagram, setInstagram] = useState(club.instagram?.url ?? '');
  const [website, setWebsite] = useState(club.website?.url ?? '');
  const [facultyName, setFacultyName] = useState(club.page.faculty?.name ?? '');
  const [facultyDept, setFacultyDept] = useState(club.page.faculty?.department ?? '');
  const [recruiting, setRecruiting] = useState(Boolean(club.page.recruiting));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const orNull = (/** @type {string} */ v) => (v.trim() ? v.trim() : null);
  const save = () => {
    const year = Number(founded);
    update.mutate(
      {
        clubId: club.clubId,
        details: {
          about: about.trim(),
          howToJoin: orNull(howToJoin),
          foundedYear: founded.trim() && Number.isInteger(year) ? year : null,
          instagramUrl: orNull(instagram),
          websiteUrl: orNull(website),
          facultyName: orNull(facultyName),
          facultyDepartment: orNull(facultyDept),
          recruiting,
        },
      },
      {
        onSuccess: () => setMessage(t('clubs.page.edit.saved')),
        onError: (error) =>
          setMessage(
            /** @type {any} */ (error)?.code === 'LINK_NOT_ALLOWED'
              ? t('clubs.page.edit.badLink')
              : t('common.error'),
          ),
      },
    );
  };
  return (
    <Card>
      <View style={{ gap: space[1] }}>
        <Text variant="h2">{t('clubs.page.edit.title')}</Text>
        <Input
          label={t('clubs.page.edit.about')}
          value={about}
          onChangeText={setAbout}
          maxLength={1000}
          multiline
        />
        <Input
          label={t('clubs.page.edit.howToJoin')}
          value={howToJoin}
          onChangeText={setHowToJoin}
          maxLength={1000}
          multiline
        />
        <Input
          label={t('clubs.page.edit.founded')}
          value={founded}
          onChangeText={setFounded}
          keyboardType="number-pad"
          maxLength={4}
        />
        <Input
          label={t('clubs.page.edit.instagram')}
          value={instagram}
          onChangeText={setInstagram}
          autoCapitalize="none"
          keyboardType="url"
        />
        <Input
          label={t('clubs.page.edit.website')}
          value={website}
          onChangeText={setWebsite}
          autoCapitalize="none"
          keyboardType="url"
        />
        <Input
          label={t('clubs.page.edit.facultyName')}
          value={facultyName}
          onChangeText={setFacultyName}
          maxLength={120}
        />
        <Input
          label={t('clubs.page.edit.facultyDept')}
          value={facultyDept}
          onChangeText={setFacultyDept}
          maxLength={120}
        />
        <Choice
          kind="checkbox"
          label={t('clubs.page.edit.recruiting')}
          selected={recruiting}
          onPress={() => setRecruiting(!recruiting)}
        />
        <Button title={t('clubs.page.edit.save')} loading={update.isPending} onPress={save} />
        {message ? <Text muted>{message}</Text> : null}
      </View>
    </Card>
  );
}

/** Members and invite codes (club admins). @param {{ club: any }} props */
function MembersPanel({ club }) {
  const { space } = useTheme();
  const members = useClubMembers(club.clubId);
  const actions = useClubMemberActions(club.clubId);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  if (!members.data) return null;
  const { members: list, invites, maxMembers } = /** @type {any} */ (members.data);
  /** @param {unknown} error */
  const failed = (error) => setMessage(membersError(error));
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubs.members.title')}</Text>
        <Text muted>
          {t('clubs.members.count', { count: list.length + invites.length, max: maxMembers })}
        </Text>
        {list.map((/** @type {any} */ m) => (
          <View key={m.memberId} style={{ gap: space[1] }}>
            <Text weight={600}>
              {m.me ? t('clubs.members.you') : m.firstName} ·{' '}
              {m.role === 'admin' ? t('clubs.role.admin') : t('clubs.role.editor')}
              {m.title ? ` · ${m.title}` : ''}
            </Text>
            <Text muted>{t('clubs.members.expires', { date: dateOf(m.expiresAt) })}</Text>
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              {m.role === 'editor' ? (
                <Button
                  compact
                  variant="ghost"
                  title={t('clubs.members.renew')}
                  onPress={() => actions.renew.mutate(m.memberId, { onError: failed })}
                />
              ) : null}
              <Button
                compact
                variant="ghost"
                title={m.me ? t('clubs.members.leave') : t('clubs.members.remove')}
                onPress={() => actions.remove.mutate(m.memberId, { onError: failed })}
              />
            </View>
          </View>
        ))}
        {invites.length > 0 ? <Text variant="h2">{t('clubs.members.openInvites')}</Text> : null}
        {invites.map((/** @type {any} */ i) => (
          <View
            key={i.inviteId}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}
          >
            <Text style={{ flex: 1 }}>
              {i.title ?? t('clubs.role.editor')} ·{' '}
              {t('clubs.members.expires', { date: dateOf(i.expiresAt) })}
            </Text>
            <Button
              compact
              variant="ghost"
              title={t('clubs.members.cancel')}
              onPress={() => actions.revoke.mutate(i.inviteId)}
            />
          </View>
        ))}
        <Input
          label={t('clubs.members.inviteTitle')}
          value={title}
          onChangeText={setTitle}
          maxLength={60}
        />
        <Button
          variant="secondary"
          title={t('clubs.members.invite')}
          loading={actions.invite.isPending}
          onPress={() =>
            actions.invite.mutate(
              { title: title.trim() || undefined },
              {
                onSuccess: (made) => {
                  setTitle('');
                  setMessage(
                    t('clubs.members.code', { code: made.code, date: dateOf(made.expiresAt) }),
                  );
                },
                onError: failed,
              },
            )
          }
        />
        {message ? <Text selectable>{message}</Text> : null}
      </View>
    </Card>
  );
}

/** @param {{ clubId: string, when: 'upcoming' | 'past', onOpen: (id: string) => void }} props */
function ClubEventList({ clubId, when, onOpen }) {
  const { space } = useTheme();
  const list = useClubEvents(clubId, when);
  if (list.isLoading) return <Loading />;
  if (list.isError) return <Failed retry={list.refetch} />;
  if (list.events.length === 0) return <Text muted>{t('clubs.events.none')}</Text>;
  return (
    <View style={{ gap: space[2] }}>
      {list.events.map((/** @type {any} */ e) => (
        <EventCard key={e.eventId} event={e} onOpen={onOpen} />
      ))}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          title={t('feed.more')}
          onPress={() => void list.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}

/**
 * Phase 26 (stage E): the club's events (Phase 23 events it hosts), upcoming and past, then its
 * event posts. Members create events for the club with the usual event form.
 * @param {{ club: any, canCreate: boolean }} props
 */
function EventsTab({ club, canCreate }) {
  const { space } = useTheme();
  const router = useRouter();
  const [view, setView] = useState(
    /** @type {{ name: 'list' } | { name: 'detail', id: string } | { name: 'form' }} */ ({
      name: 'list',
    }),
  );
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const back = () => setView({ name: 'list' });
  if (view.name === 'detail') {
    return (
      <EventDetail
        eventId={view.id}
        onBack={back}
        onManage={() => router.push('/events')}
        onEdit={() => router.push('/events')}
      />
    );
  }
  if (view.name === 'form') {
    return (
      <EventForm
        clubId={club.clubId}
        onDone={(res) => {
          back();
          if (res) setNotice(t('clubs.events.created'));
        }}
      />
    );
  }
  const open = (/** @type {string} */ id) => setView({ name: 'detail', id });
  return (
    <View style={{ gap: space[3] }}>
      {canCreate ? (
        <Button
          variant="secondary"
          title={t('clubs.events.create')}
          onPress={() => setView({ name: 'form' })}
        />
      ) : null}
      {notice ? <Text muted>{notice}</Text> : null}
      <Text variant="h2">{t('clubs.events.upcoming')}</Text>
      <ClubEventList clubId={club.clubId} when="upcoming" onOpen={open} />
      <Text variant="h2">{t('clubs.events.past')}</Text>
      <ClubEventList clubId={club.clubId} when="past" onOpen={open} />
      <Text variant="h2">{t('clubs.events.posts')}</Text>
      <PostsList club={club} when="upcoming" />
      <PostsList club={club} when="past" />
    </View>
  );
}

/**
 * Phase 26 (stage E): hand the club to one of its editors (staff approve). I choose whether I
 * stay as an editor or leave.
 * @param {{ club: any }} props
 */
function HandoverPanel({ club }) {
  const { space } = useTheme();
  const members = useClubMembers(club.clubId);
  const handover = useClubHandover(club.clubId);
  const [memberId, setMemberId] = useState('');
  const [outgoing, setOutgoing] = useState(/** @type {'editor' | 'leave'} */ ('editor'));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (!members.data) return null;
  const data = /** @type {any} */ (members.data);
  const open = data.handover;
  const candidates = handoverCandidates(data.members);
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubs.handover.title')}</Text>
        {open ? (
          <>
            <Text>{t('clubs.handover.pending', { name: open.successor.firstName })}</Text>
            <Button
              variant="ghost"
              title={t('clubs.handover.cancel')}
              loading={handover.cancel.isPending}
              onPress={() => handover.cancel.mutate()}
            />
          </>
        ) : candidates.length === 0 ? (
          <Text muted>{t('clubs.handover.noEditors')}</Text>
        ) : (
          <>
            <Text muted>{t('clubs.handover.intro')}</Text>
            <Text variant="label">{t('clubs.handover.successor')}</Text>
            {candidates.map((/** @type {any} */ m) => (
              <Choice
                key={m.memberId}
                wide
                label={`${m.firstName}${m.title ? ` · ${m.title}` : ''}`}
                selected={memberId === m.memberId}
                onPress={() => setMemberId(m.memberId)}
              />
            ))}
            <Text variant="label">{t('clubs.handover.outgoing')}</Text>
            {
              /** @type {const} */ (['editor', 'leave']).map((value) => (
                <Choice
                  key={value}
                  wide
                  label={value === 'editor' ? t('clubs.handover.stay') : t('clubs.handover.leave')}
                  selected={outgoing === value}
                  onPress={() => setOutgoing(value)}
                />
              ))
            }
            {error ? <Text accessibilityRole="alert">{error}</Text> : null}
            <Button
              variant="secondary"
              title={t('clubs.handover.send')}
              disabled={!memberId}
              loading={handover.nominate.isPending}
              onPress={() => {
                setError(null);
                handover.nominate.mutate(
                  { memberId, outgoing },
                  { onError: () => setError(t('clubs.handover.failed')) },
                );
              }}
            />
          </>
        )}
      </View>
    </Card>
  );
}

/**
 * Phase 26 (stage D): the club page with `clubs.v1` on — logo, verified tick, counts, Follow and
 * the notification bell; tabs Posts, Events, Team, About (and Manage for club admins). Posts
 * never name their author; the Team tab shows first names and titles only.
 * @param {{ club: any }} props
 */
export function ClubScreenV1({ club: c }) {
  const router = useRouter();
  const { space, colors } = useTheme();
  const page = c.page;
  const rights = clubPageRights(page);
  const tabs = clubPageTabs(page);
  const [tab, setTab] = useState('posts');
  const follow = useFollowClub();
  const notify = useSetClubNotify();
  const mute = useMuteClub();
  const [reporting, setReporting] = useState(false);
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: space[4], gap: space[3] }}>
        <Card>
          <View style={{ gap: space[2] }}>
            {page.cover ? (
              <Image
                source={{ uri: page.cover.w1080 }}
                accessibilityIgnoresInvertColors
                accessible={false}
                resizeMode="cover"
                style={{ width: '100%', aspectRatio: 3, borderRadius: 16 }}
              />
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <ClubLogo club={c} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
                  <Text variant="h1">{c.name}</Text>
                  {page.verified ? (
                    <View accessible accessibilityLabel={t('clubs.dir.verified')}>
                      <Icon icon={icons.verified} size={24} color={colors.primary} />
                    </View>
                  ) : null}
                </View>
                <Text muted>
                  {t(clubCategoryKey(c.category))} · {c.collegeName ?? 'Vouch'}
                </Text>
                <Text muted>
                  {t('club.followers', { count: c.followerCount ?? 0 })} ·{' '}
                  {t('clubs.page.posts', { count: page.postCount })}
                </Text>
              </View>
            </View>
            {c.about ? <Text>{c.about.split('\n')[0]}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              <Button
                compact
                variant={c.following ? 'secondary' : 'primary'}
                title={c.following ? t('club.following') : t('club.follow')}
                loading={follow.isPending}
                onPress={() =>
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
              />
              {c.following ? (
                <Button
                  compact
                  variant="ghost"
                  icon={icons.notifications}
                  title={page.notify ? t('clubs.page.notifyOff') : t('clubs.page.notifyOn')}
                  loading={notify.isPending}
                  onPress={() => notify.mutate({ clubId: c.clubId, notify: !page.notify })}
                />
              ) : null}
              {rights.post ? (
                <Button
                  compact
                  variant="secondary"
                  title={t('clubs.page.newPost')}
                  onPress={() => router.push(`/club-posting/${c.clubId}`)}
                />
              ) : null}
              <Button
                compact
                variant="ghost"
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
            {notice ? <Text muted>{notice}</Text> : null}
          </View>
        </Card>
        {rights.claim ? <ClaimClubForm club={c} /> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {tabs.map((value) => (
            <Choice
              key={value}
              label={t(TAB_KEYS.get(value) ?? 'clubs.page.tab.posts')}
              selected={tab === value}
              onPress={() => setTab(value)}
            />
          ))}
        </ScrollView>
        {tab === 'posts' ? <PostsList club={c} when="posts" canPin={rights.pin} /> : null}
        {tab === 'events' ? <EventsTab club={c} canCreate={rights.post} /> : null}
        {tab === 'team' ? <TeamTab club={c} /> : null}
        {tab === 'about' ? <AboutTab club={c} /> : null}
        {tab === 'manage' && rights.manage ? (
          <View style={{ gap: space[3] }}>
            <PageImages club={c} />
            <PageForm club={c} />
            <MembersPanel club={c} />
            <HandoverPanel club={c} />
          </View>
        ) : null}
      </ScrollView>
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

/** A suspended or missing club page. */
export function ClubUnavailable() {
  return <EmptyState title={t('clubs.page.unavailable')} />;
}
