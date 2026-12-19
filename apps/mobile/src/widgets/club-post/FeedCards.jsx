// @ts-check
import {
  eventWhen,
  GOSSIP_REACTIONS,
  GOSSIP_REPORT_REASONS,
  postShareUrl,
  useFollowClub,
  useGossipReaction,
  useInterest,
  useLikePost,
  useMuteClub,
  useReportGossipPost,
  useSavePost,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  ActionBar,
  AvatarDotStack,
  Badge,
  Bell,
  Bookmark,
  Burst,
  Button,
  Carousel,
  DateBadge,
  GradientTextCard,
  Heart,
  Icon,
  EllipsisVertical,
  Share2,
  Sheet,
  Text,
  Toast,
  useBurst,
  useDoubleTapGesture,
  useTheme,
} from '@vouch/ui-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { ReportContentSheet } from '../../features/content-report/ReportContentSheet.jsx';
import { WEB_URL } from '../../shared/config/index.js';
import { ClubLogo, ShownLink } from './PostCard.jsx';

/**
 * The Phase 25 feed cards for mobile, in step with the web: the club (never a person), likes as
 * a count, follow, save; student events with area and city only; gossip with no author.
 * Double-tap likes, marks Interested, opens the event or gives ☕; every gesture has a button.
 */

/** "3h" style age. @param {string | null | undefined} iso */
export function ago(iso) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return t('newFeed.ago.now');
  if (minutes < 60) return t('newFeed.ago.m', { n: minutes });
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? t('newFeed.ago.h', { n: hours })
    : t('newFeed.ago.d', { n: Math.round(hours / 24) });
}

/** "Complete your profile to…", a rate-limit note, or a retry note. @param {unknown} error @param {string} pendingKey */
export function actionNotice(error, pendingKey) {
  const code = /** @type {any} */ (error)?.code;
  if (code === 'PROFILE_INCOMPLETE') return t(/** @type {any} */ (pendingKey));
  if (code === 'RATE_LIMITED') return t('newFeed.rateLimited');
  return t('newFeed.failed');
}

/** expo-image for carousel pictures (cached, with a fade). @param {any} image @param {{ width: number, height: number }} size */
const renderImage = (image, size) => (
  <Image
    source={{ uri: image.src1080 }}
    style={{ ...size, backgroundColor: image.color ?? undefined }}
    contentFit="cover"
    transition={150}
    accessible={false}
  />
);

/**
 * One icon action. A pending profile sees it locked (state disabled) and gets a hint on press.
 * @param {{ icon: any, label: string, pressed?: boolean, locked?: boolean, onPress: () => void, onLocked?: () => void }} props
 */
function Action({ icon, label, pressed = false, locked = false, onPress, onLocked }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: pressed, disabled: locked }}
      onPress={() => (locked ? onLocked?.() : onPress())}
      hitSlop={6}
      style={{
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: locked ? 0.5 : 1,
      }}
    >
      <Icon icon={icon} size={24} color={pressed ? colors.primary : colors.text} />
    </Pressable>
  );
}

/** Follow / Following for a club. @param {{ club: any, following: boolean, locked: boolean, onNotice: (m: string) => void }} props */
export function FollowButton({ club, following, locked, onNotice }) {
  const follow = useFollowClub();
  if (club.official && !following) return null;
  return (
    <Button
      compact
      variant={following ? 'secondary' : 'primary'}
      title={following ? t('newFeed.following') : t('newFeed.follow')}
      accessibilityLabel={
        following
          ? t('newFeed.followingClub', { club: club.name })
          : t('newFeed.followClub', { club: club.name })
      }
      selected={following}
      locked={locked}
      onPress={() => {
        if (locked) return onNotice(t('newFeed.pending.follow'));
        follow.mutate(
          { clubId: club.clubId, following: !following },
          { onError: (e) => onNotice(actionNotice(e, 'newFeed.pending.follow')) },
        );
        return undefined;
      }}
    />
  );
}

/** @param {{ children: import('react').ReactNode }} props */
function Hairline({ children }) {
  const { colors, space } = useTheme();
  return (
    <View
      style={{
        gap: space[2],
        paddingVertical: space[3],
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      {children}
    </View>
  );
}

/**
 * A club post (update, club event or announcement).
 * @param {{ post: any, type: string, pending: boolean }} props
 */
export function FeedPostCard({ post, type, pending }) {
  const { space, colors } = useTheme();
  const router = useRouter();
  const like = useLikePost();
  const save = useSavePost();
  const interest = useInterest();
  const mute = useMuteClub();
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(/** @type {null | 'post' | 'club'} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const club = post.club;
  const event = post.event;
  const isEvent = post.kind === 'event';

  const toggleLike = useCallback(
    (/** @type {boolean} */ on) => {
      if (pending) return setNotice(t('newFeed.pending.like'));
      like.mutate(
        { postId: post.postId, liked: on },
        { onError: (e) => setNotice(actionNotice(e, 'newFeed.pending.like')) },
      );
      return undefined;
    },
    [like, pending, post.postId],
  );
  const toggleInterest = useCallback(
    (/** @type {boolean} */ on) => {
      if (pending) return setNotice(t('newFeed.pending.interested'));
      interest.mutate(
        { postId: post.postId, interested: on },
        { onError: (e) => setNotice(actionNotice(e, 'newFeed.pending.interested')) },
      );
      return undefined;
    },
    [interest, pending, post.postId],
  );
  const { burst, trigger } = useBurst(
    useCallback(() => {
      if (isEvent) {
        if (!post.interested) toggleInterest(true);
      } else if (!post.liked) toggleLike(true);
    }, [isEvent, post.interested, post.liked, toggleInterest, toggleLike]),
  );
  const tapHero = useDoubleTapGesture(trigger);
  const images = post.images.map((/** @type {any} */ image, /** @type {number} */ i) => ({
    src400: image.w400,
    src1080: image.w1080,
    width: image.width,
    height: image.height,
    color: image.color,
    alt: t('feed.photo', { n: i + 1, total: post.images.length, club: club.name }),
  }));
  const meta = [
    club.collegeName,
    type === 'announcement' ? t('newFeed.announcement') : null,
    post.pinned && type !== 'announcement' ? t('newFeed.pinned') : null,
    post.audience === 'college' ? t('newFeed.collegeOnly') : null,
    ago(post.publishedAt),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Hairline>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <ClubLogo club={club} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Text
              weight={700}
              accessibilityRole="link"
              onPress={() => router.push(`/clubs/${club.clubId}`)}
            >
              {club.name}
            </Text>
            {club.official ? <Badge tone="accent">{t('newFeed.official')}</Badge> : null}
          </View>
          <Text variant="caption" muted numberOfLines={1}>
            {meta}
          </Text>
        </View>
        <FollowButton
          club={club}
          following={Boolean(post.following)}
          locked={pending}
          onNotice={setNotice}
        />
        <Action
          icon={EllipsisVertical}
          label={t('feed.more.actions')}
          onPress={() => setMenu(true)}
        />
      </View>

      <View>
        {images.length > 0 ? (
          <Carousel
            images={images}
            label={club.name}
            onDoubleTap={trigger}
            renderImage={renderImage}
          />
        ) : event ? (
          <Pressable
            onPress={tapHero}
            accessibilityLabel={event.title}
            accessibilityHint={t('newFeed.doubleTap.hint', { action: t('newFeed.interested') })}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              padding: space[4],
              borderRadius: 16,
              backgroundColor: colors.surface,
            }}
          >
            <DateBadge date={event.startsAt} />
            <View style={{ flex: 1 }}>
              <Text variant="h2">{event.title}</Text>
              <Text muted>{eventWhen(event)}</Text>
            </View>
          </Pressable>
        ) : (
          <GradientTextCard
            seed={post.postId}
            label={post.body}
            hint={t('newFeed.doubleTap.hint', { action: t('newFeed.like') })}
            onDoubleTap={trigger}
          >
            <Text variant="h2" color="#FFFFFF">
              {post.body}
            </Text>
          </GradientTextCard>
        )}
        <Burst show={burst} symbol={isEvent ? '🔔' : '♥'} />
      </View>

      <ActionBar
        label={t('newFeed.actions')}
        end={
          <Action
            icon={Bookmark}
            label={post.saved ? t('newFeed.unsave') : t('newFeed.save')}
            pressed={Boolean(post.saved)}
            onPress={() =>
              save.mutate(
                { postId: post.postId, saved: !post.saved },
                { onError: (e) => setNotice(actionNotice(e, 'newFeed.failed')) },
              )
            }
          />
        }
      >
        {isEvent ? (
          <Action
            icon={Bell}
            label={post.interested ? t('newFeed.notInterested') : t('newFeed.interested')}
            pressed={Boolean(post.interested)}
            locked={pending}
            onLocked={() => setNotice(t('newFeed.pending.interested'))}
            onPress={() => toggleInterest(!post.interested)}
          />
        ) : null}
        <Action
          icon={Heart}
          label={post.liked ? t('newFeed.unlike') : t('newFeed.like')}
          pressed={Boolean(post.liked)}
          locked={pending}
          onLocked={() => setNotice(t('newFeed.pending.like'))}
          onPress={() => toggleLike(!post.liked)}
        />
        <Action
          icon={Share2}
          label={t('newFeed.share')}
          onPress={() =>
            void Share.share({
              message: postShareUrl(WEB_URL, post.postId),
              url: postShareUrl(WEB_URL, post.postId),
            }).catch(() => {})
          }
        />
      </ActionBar>

      {post.likeCount > 0 ? (
        <Text weight={700}>
          {post.likeCount === 1
            ? t('newFeed.like.one')
            : t('newFeed.likes', { count: post.likeCount })}
        </Text>
      ) : null}
      {event ? (
        <View style={{ gap: space[1] }}>
          {post.ended ? <Badge>{t('feed.ended')}</Badge> : null}
          {event.venue || event.city ? (
            <Text muted>{[event.venue, event.city].filter(Boolean).join(', ')}</Text>
          ) : null}
          {event.registration ? (
            <ShownLink link={event.registration} label={t('feed.event.register')} />
          ) : null}
          <AvatarDotStack
            count={post.interestCount}
            label={t('newFeed.interestedCount', { count: post.interestCount })}
          />
        </View>
      ) : null}
      {images.length > 0 || event ? (
        <Text numberOfLines={3}>
          <Text weight={700}>{club.name} </Text>
          {post.body}
        </Text>
      ) : null}
      {post.links.map((/** @type {any} */ link) => (
        <ShownLink key={link.url} link={link} />
      ))}
      {post.editedAt ? (
        <Text variant="caption" muted>
          {t('newFeed.edited')}
        </Text>
      ) : null}
      {notice ? <Toast message={notice} onDismiss={() => setNotice(null)} /> : null}

      <Sheet open={menu} onClose={() => setMenu(false)} title={club.name}>
        <Button
          variant="ghost"
          title={t('feed.openClub')}
          onPress={() => {
            setMenu(false);
            router.push(`/clubs/${club.clubId}`);
          }}
        />
        {club.official ? null : (
          <Button
            variant="ghost"
            title={t('feed.hideClub')}
            onPress={() => {
              mute.mutate({ clubId: club.clubId, muted: true });
              setMenu(false);
              setNotice(t('feed.hidden', { club: club.name }));
            }}
          />
        )}
        <Button
          variant="ghost"
          title={t('feed.reportPost')}
          onPress={() => {
            setMenu(false);
            setReport('post');
          }}
        />
        {club.official ? null : (
          <Button
            variant="ghost"
            title={t('feed.reportClub')}
            onPress={() => {
              setMenu(false);
              setReport('club');
            }}
          />
        )}
      </Sheet>
      {report ? (
        <ReportContentSheet
          open
          onClose={() => setReport(null)}
          targetType={report}
          targetId={report === 'post' ? post.postId : club.clubId}
        />
      ) : null}
    </Hairline>
  );
}

/**
 * A student event: date, area and city (never an address), going as dots; opens the event.
 * @param {{ event: any, onOpen: (eventId: string) => void }} props
 */
export function FeedEventCard({ event, onOpen }) {
  const { space, colors } = useTheme();
  const open = useCallback(() => onOpen(event.eventId), [event.eventId, onOpen]);
  const { burst, trigger } = useBurst(open);
  const tap = useDoubleTapGesture(trigger);
  return (
    <Hairline>
      <Text variant="caption" muted>
        {event.emoji} {t('events.feed.title')} ·{' '}
        {t('newFeed.event.where', { area: event.area, city: event.city })}
      </Text>
      <View>
        {event.cover ? (
          <Carousel
            images={[
              {
                src400: event.cover.w400,
                src1080: event.cover.w1080,
                width: event.cover.width,
                height: event.cover.height,
                color: event.cover.color,
                alt: event.title,
              },
            ]}
            label={event.title}
            onDoubleTap={trigger}
            renderImage={renderImage}
          />
        ) : (
          <Pressable
            onPress={tap}
            accessibilityLabel={event.title}
            accessibilityHint={t('newFeed.doubleTap.hint', { action: t('newFeed.event.open') })}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              padding: space[4],
              borderRadius: 16,
              backgroundColor: colors.surface,
            }}
          >
            <DateBadge date={event.startsAt} />
            <Text variant="h2" style={{ flex: 1 }}>
              {event.title}
            </Text>
          </Pressable>
        )}
        <Burst show={burst} symbol="✨" />
      </View>
      <Text variant="h2">{event.title}</Text>
      <Text muted>{new Date(event.startsAt).toLocaleString()}</Text>
      <AvatarDotStack
        count={event.goingCount}
        label={t('newFeed.event.going', { count: event.goingCount })}
      />
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <Button compact title={t('newFeed.event.join')} onPress={open} />
        <Button compact variant="ghost" title={t('newFeed.event.details')} onPress={open} />
      </View>
    </Hairline>
  );
}

/**
 * Gossip in the feed: "☕ Campus Tea", the nickname, tinted text, reactions. No author, ever.
 * @param {{ post: any, pending: boolean }} props
 */
export function FeedGossipCard({ post, pending }) {
  const { space } = useTheme();
  const { react, clear } = useGossipReaction();
  const report = useReportGossipPost();
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const [reporting, setReporting] = useState(false);
  /** @param {string} id */
  const toggle = (id) => {
    if (pending) return setNotice(t('newFeed.pending.react'));
    const onError = (/** @type {unknown} */ e) =>
      setNotice(actionNotice(e, 'newFeed.pending.react'));
    if (post.myReaction === id) clear.mutate(post.id, { onError });
    else react.mutate({ id: post.id, reaction: /** @type {any} */ (id) }, { onError });
    return undefined;
  };
  const { burst, trigger } = useBurst(
    useCallback(() => {
      if (pending) setNotice(t('newFeed.pending.react'));
      else if (post.myReaction !== 'coffee') react.mutate({ id: post.id, reaction: 'coffee' });
    }, [pending, post.id, post.myReaction, react]),
  );
  return (
    <Hairline>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text weight={700}>{t('newFeed.gossip.header')}</Text>
        <Badge>{post.nickname}</Badge>
        <Text variant="caption" muted>
          {ago(post.postedAt)}
        </Text>
      </View>
      <View>
        <GradientTextCard
          seed={post.id}
          label={post.body}
          hint={t('newFeed.doubleTap.hint', { action: '☕' })}
          onDoubleTap={trigger}
        >
          <Text variant="h2" color="#FFFFFF">
            {post.body}
          </Text>
        </GradientTextCard>
        <Burst show={burst} symbol="☕" />
      </View>
      <View
        accessibilityLabel={t('gossip.reaction.bar')}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}
      >
        {GOSSIP_REACTIONS.map((r) => (
          <Button
            key={r.id}
            compact
            variant={post.myReaction === r.id ? 'primary' : 'ghost'}
            title={`${r.emoji} ${post.reactions[r.id]}`}
            accessibilityLabel={`${t(r.labelKey)}: ${post.reactions[r.id]}`}
            selected={post.myReaction === r.id}
            locked={pending}
            onPress={() => toggle(r.id)}
          />
        ))}
        {post.mine ? null : (
          <Button
            compact
            variant="ghost"
            title={t('gossip.report')}
            onPress={() => setReporting(true)}
          />
        )}
      </View>
      {notice ? <Toast message={notice} onDismiss={() => setNotice(null)} /> : null}
      <Sheet open={reporting} onClose={() => setReporting(false)} title={t('gossip.report.title')}>
        {GOSSIP_REPORT_REASONS.map(([value, key]) => (
          <Button
            key={value}
            variant="secondary"
            title={t(key)}
            disabled={report.isPending}
            onPress={() =>
              report.mutate(
                { id: post.id, reason: value },
                {
                  onSuccess: () => {
                    setReporting(false);
                    setNotice(t('gossip.report.thanks'));
                  },
                },
              )
            }
          />
        ))}
      </Sheet>
    </Hairline>
  );
}

/** One feed item by type. @param {{ item: any, pending: boolean, onOpenEvent: (id: string) => void }} props */
export function FeedItem({ item, pending, onOpenEvent }) {
  if (item.type === 'event') return <FeedEventCard event={item.event} onOpen={onOpenEvent} />;
  if (item.type === 'gossip') return <FeedGossipCard post={item.gossip} pending={pending} />;
  return <FeedPostCard post={item.post} type={item.type} pending={pending} />;
}
