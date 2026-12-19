// @ts-check
import {
  eventWhen,
  GOSSIP_REACTIONS,
  GOSSIP_REPORT_REASONS as REPORT_REASONS,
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
  Carousel,
  DateBadge,
  Flag,
  GradientTextCard,
  Heart,
  Icon,
  Modal,
  EllipsisVertical,
  Share2,
  Toast,
  icons,
  useDoubleTap,
} from '@vouch/ui-web';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { ReportContentModal } from '../../features/content-report/ReportContentModal.jsx';
import { ClubLogo, ShownLink } from './PostCard.jsx';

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

/**
 * Feedback for an action: a pending profile gets "Complete your profile to…", a rate limit a
 * gentle note, anything else a retry note.
 * @param {unknown} error @param {string} pendingKey
 */
export function actionNotice(error, pendingKey) {
  const code = /** @type {any} */ (error)?.code;
  if (code === 'PROFILE_INCOMPLETE') return t(/** @type {any} */ (pendingKey));
  if (code === 'RATE_LIMITED') return t('newFeed.rateLimited');
  return t('newFeed.failed');
}

/**
 * One icon action: a real button (aria-pressed when it toggles). A pending profile sees it as
 * disabled (aria-disabled, still focusable) and a "Complete your profile" hint on press.
 * @param {{ icon: any, label: string, pressed?: boolean, locked?: boolean, onPress: () => void, onLocked?: () => void }} props
 */
function Action({ icon, label, pressed, locked = false, onPress, onLocked }) {
  return (
    <button
      type="button"
      className="v-action"
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={locked || undefined}
      onClick={() => (locked ? onLocked?.() : onPress())}
    >
      <Icon icon={icon} size={24} />
    </button>
  );
}

/**
 * A caption clamped to two lines with "more".
 * @param {{ lead?: string, text: string }} props
 */
function Caption({ lead, text }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 140 || text.split('\n').length > 2;
  return (
    <p className={`w-f2-caption${open || !long ? '' : ' w-f2-caption--clamp'}`}>
      {lead ? <strong>{lead} </strong> : null}
      {text}
      {long ? (
        <>
          {' '}
          <button type="button" className="w-f2-link" onClick={() => setOpen((o) => !o)}>
            {open ? t('newFeed.caption.less') : t('newFeed.caption.more')}
          </button>
        </>
      ) : null}
    </p>
  );
}

/**
 * The follow button in a card header ("Follow" / "Following").
 * @param {{ club: any, following: boolean, locked: boolean, onNotice: (m: string) => void }} props
 */
export function FollowButton({ club, following, locked, onNotice }) {
  const follow = useFollowClub();
  if (club.official && !following) return null;
  return (
    <button
      type="button"
      className={`w-f2-follow${following ? ' w-f2-follow--on' : ''}`}
      aria-pressed={following}
      aria-disabled={locked || undefined}
      aria-label={
        following
          ? t('newFeed.followingClub', { club: club.name })
          : t('newFeed.followClub', { club: club.name })
      }
      onClick={() => {
        if (locked) {
          onNotice(t('newFeed.pending.follow'));
          return;
        }
        follow.mutate(
          { clubId: club.clubId, following: !following },
          { onError: (e) => onNotice(actionNotice(e, 'newFeed.pending.follow')) },
        );
      }}
    >
      {following ? t('newFeed.following') : t('newFeed.follow')}
    </button>
  );
}

/**
 * A club post (update, club event or announcement) in the redesigned anatomy: header → media →
 * actions → caption → footer. Shows the club, never a person. Double-tap: like (updates) or
 * Interested (events), with a burst; the buttons do the same.
 * @param {{ post: any, type: string, pending: boolean }} props
 */
export function FeedPostCard({ post, type, pending }) {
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
  const { burst, trigger } = useDoubleTap(
    useCallback(() => {
      if (isEvent) {
        if (!post.interested) toggleInterest(true);
      } else if (!post.liked) toggleLike(true);
    }, [isEvent, post.interested, post.liked, toggleInterest, toggleLike]),
  );

  const images = post.images.map((/** @type {any} */ image, /** @type {number} */ i) => ({
    src400: image.w400,
    src1080: image.w1080,
    width: image.width,
    height: image.height,
    color: image.color,
    alt: t('feed.photo', { n: i + 1, total: post.images.length, club: club.name }),
  }));

  async function share() {
    const url = postShareUrl(globalThis.location.origin, post.postId);
    try {
      if (globalThis.navigator.share) {
        await globalThis.navigator.share({ title: event?.title ?? club.name, url });
        return;
      }
      await globalThis.navigator.clipboard.writeText(url);
      setNotice(t('feed.shareCopied'));
    } catch {
      // Sharing cancelled.
    }
  }

  const likeLabel = post.liked ? t('newFeed.unlike') : t('newFeed.like');
  return (
    <article className="w-f2-card" aria-labelledby={`post-${post.postId}`}>
      <header className="w-f2-head">
        <ClubLogo club={club} />
        <div className="w-f2-head__text">
          <p className="w-f2-head__name">
            <Link to={`/clubs/${club.clubId}`} className="w-post__club-name">
              {club.name}
            </Link>
            {club.official ? <Badge tone="accent">{t('newFeed.official')}</Badge> : null}
          </p>
          <p className="w-f2-head__meta">
            {[
              club.collegeName,
              type === 'announcement' ? t('newFeed.announcement') : null,
              post.pinned && type !== 'announcement' ? t('newFeed.pinned') : null,
              post.audience === 'college' ? t('newFeed.collegeOnly') : null,
              ago(post.publishedAt),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <FollowButton
          club={club}
          following={Boolean(post.following)}
          locked={pending}
          onNotice={setNotice}
        />
        <button
          type="button"
          className="v-action"
          aria-label={t('feed.more.actions')}
          onClick={() => setMenu(true)}
        >
          <Icon icon={EllipsisVertical} size={24} />
        </button>
      </header>

      <div className="w-f2-media">
        {images.length > 0 ? (
          <Carousel images={images} label={club.name} onDoubleTap={trigger} />
        ) : event ? (
          <div className="w-f2-event-hero" onDoubleClick={trigger}>
            <DateBadge date={event.startsAt} />
            <div>
              <p className="w-f2-event-hero__title">{event.title}</p>
              <p className="w-muted">{eventWhen(event)}</p>
            </div>
          </div>
        ) : (
          <GradientTextCard seed={post.postId} onDoubleTap={trigger}>
            <span className="w-f2-gradient-text">{post.body}</span>
          </GradientTextCard>
        )}
        <Burst show={burst} symbol={isEvent ? '🔔' : '♥'} />
      </div>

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
          label={likeLabel}
          pressed={Boolean(post.liked)}
          locked={pending}
          onLocked={() => setNotice(t('newFeed.pending.like'))}
          onPress={() => toggleLike(!post.liked)}
        />
        <Action icon={Share2} label={t('newFeed.share')} onPress={() => void share()} />
      </ActionBar>

      <div className="w-f2-body">
        {post.likeCount > 0 ? (
          <p className="w-f2-count">
            {post.likeCount === 1
              ? t('newFeed.like.one')
              : t('newFeed.likes', { count: post.likeCount })}
          </p>
        ) : null}
        {event ? (
          <>
            <h3 id={`post-${post.postId}`} className="w-f2-title">
              {event.title}
              {post.ended ? <Badge>{t('feed.ended')}</Badge> : null}
            </h3>
            <p className="w-f2-when">{eventWhen(event)}</p>
            {event.venue || event.city ? (
              <p className="w-muted">{[event.venue, event.city].filter(Boolean).join(', ')}</p>
            ) : null}
            {event.registration ? (
              <p>
                <ShownLink link={event.registration} label={t('feed.event.register')} />
              </p>
            ) : null}
            <AvatarDotStack
              count={post.interestCount}
              label={t('newFeed.interestedCount', { count: post.interestCount })}
            />
          </>
        ) : (
          <h3 id={`post-${post.postId}`} className="v-visually-hidden">
            {club.name}
          </h3>
        )}
        {images.length > 0 || event ? <Caption lead={club.name} text={post.body} /> : null}
        {post.links.length > 0 ? (
          <ul className="w-f2-links">
            {post.links.map((/** @type {any} */ link) => (
              <li key={link.url}>
                <ShownLink link={link} />
              </li>
            ))}
          </ul>
        ) : null}
        {post.editedAt ? <p className="w-f2-foot">{t('newFeed.edited')}</p> : null}
      </div>

      {notice ? <Toast message={notice} onDismiss={() => setNotice(null)} /> : null}
      <Modal open={menu} onClose={() => setMenu(false)} title={club.name}>
        <ul className="w-links">
          <li>
            <Link to={`/clubs/${club.clubId}`}>{t('feed.openClub')}</Link>
          </li>
          {club.official ? null : (
            <li>
              <button
                type="button"
                onClick={() => {
                  mute.mutate({ clubId: club.clubId, muted: true });
                  setMenu(false);
                  setNotice(t('feed.hidden', { club: club.name }));
                }}
              >
                {t('feed.hideClub')}
              </button>
            </li>
          )}
          <li>
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                setReport('post');
              }}
            >
              <Icon icon={Flag} size={20} /> {t('feed.reportPost')}
            </button>
          </li>
          {club.official ? null : (
            <li>
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setReport('club');
                }}
              >
                <Icon icon={Flag} size={20} /> {t('feed.reportClub')}
              </button>
            </li>
          )}
        </ul>
      </Modal>
      {report ? (
        <ReportContentModal
          open
          onClose={() => setReport(null)}
          targetType={report}
          targetId={report === 'post' ? post.postId : club.clubId}
        />
      ) : null}
    </article>
  );
}

/**
 * A student event (events module): cover, date badge, area and city (never an address), who
 * is going as dots. The card and double-tap open the event in a sheet, where "Request to join"
 * is the existing join flow.
 * @param {{ event: any, onOpen: (eventId: string) => void }} props
 */
export function FeedEventCard({ event, onOpen }) {
  const open = useCallback(() => onOpen(event.eventId), [event.eventId, onOpen]);
  const { burst, trigger } = useDoubleTap(open);
  const titleId = `event-${event.eventId}`;
  return (
    <article className="w-f2-card" aria-labelledby={titleId}>
      <header className="w-f2-head">
        <span className="w-club__logo w-club__logo--initial" aria-hidden="true">
          {event.emoji}
        </span>
        <div className="w-f2-head__text">
          <p className="w-f2-head__name">{t('events.feed.title')}</p>
          <p className="w-f2-head__meta">
            {t('newFeed.event.where', { area: event.area, city: event.city })}
          </p>
        </div>
      </header>
      <div className="w-f2-media">
        {event.cover ? (
          <Carousel
            images={[
              {
                src400: event.cover.w400,
                src1080: event.cover.w1080,
                width: event.cover.width,
                height: event.cover.height,
                color: event.cover.color,
                alt: '',
              },
            ]}
            label={event.title}
            onDoubleTap={trigger}
          />
        ) : (
          <div className="w-f2-event-hero" onDoubleClick={trigger}>
            <DateBadge date={event.startsAt} />
            <p className="w-f2-event-hero__title">
              <span aria-hidden="true">{event.emoji} </span>
              {event.title}
            </p>
          </div>
        )}
        <Burst show={burst} symbol="✨" />
      </div>
      <div className="w-f2-body">
        <h3 id={titleId} className="w-f2-title">
          {event.title}
        </h3>
        <p className="w-f2-when">{new Date(event.startsAt).toLocaleString()}</p>
        <AvatarDotStack
          count={event.goingCount}
          label={t('newFeed.event.going', { count: event.goingCount })}
        />
        <div className="w-row">
          <button type="button" className="v-button v-button--primary" onClick={open}>
            <span className="v-button__label">{t('newFeed.event.join')}</span>
          </button>
          <button type="button" className="v-button v-button--ghost" onClick={open}>
            <span className="v-button__label">{t('newFeed.event.details')}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Gossip in the feed: "Campus Tea", the nickname as a chip, the text on a tinted card, the
 * reactions. No author, ever. Double-tap gives ☕ (the bar does the same).
 * @param {{ post: any, pending: boolean }} props
 */
export function FeedGossipCard({ post, pending }) {
  const { react, clear } = useGossipReaction();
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
  const { burst, trigger } = useDoubleTap(
    useCallback(() => {
      if (pending) setNotice(t('newFeed.pending.react'));
      else if (post.myReaction !== 'coffee') react.mutate({ id: post.id, reaction: 'coffee' });
    }, [pending, post.id, post.myReaction, react]),
  );
  const titleId = `gossip-${post.id}`;
  return (
    <article className="w-f2-card w-f2-card--gossip" aria-labelledby={titleId}>
      <header className="w-f2-head">
        <span className="w-club__logo w-club__logo--initial" aria-hidden="true">
          <Icon icon={icons.gossip} />
        </span>
        <div className="w-f2-head__text">
          <p id={titleId} className="w-f2-head__name">
            {t('newFeed.gossip.header')}
          </p>
          <p className="w-f2-head__meta">
            <span className="w-f2-chip">{post.nickname}</span> · {ago(post.postedAt)}
          </p>
        </div>
      </header>
      <div className="w-f2-media">
        <GradientTextCard seed={post.id} onDoubleTap={trigger}>
          <span className="w-f2-gradient-text">{post.body}</span>
        </GradientTextCard>
        <Burst show={burst} symbol="☕" />
      </div>
      <div className="w-gossip-card__bar" role="group" aria-label={t('gossip.reaction.bar')}>
        {GOSSIP_REACTIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`w-gossip-react${post.myReaction === r.id ? ' w-gossip-react--on' : ''}`}
            aria-pressed={post.myReaction === r.id}
            aria-disabled={pending || undefined}
            aria-label={`${t(r.labelKey)}: ${post.reactions[r.id]}`}
            onClick={() => toggle(r.id)}
          >
            <span aria-hidden="true">{r.emoji}</span>
            <span>{post.reactions[r.id]}</span>
          </button>
        ))}
        {post.mine ? null : (
          <button type="button" className="w-gossip-report" onClick={() => setReporting(true)}>
            {t('gossip.report')}
          </button>
        )}
      </div>
      {reporting ? (
        <GossipReport
          id={post.id}
          onDone={(m) => {
            setReporting(false);
            if (m) setNotice(m);
          }}
        />
      ) : null}
      {notice ? <Toast message={notice} onDismiss={() => setNotice(null)} /> : null}
    </article>
  );
}

/** @param {{ id: string, onDone: (message: string | null) => void }} props */
function GossipReport({ id, onDone }) {
  const report = useReportGossipPost();
  return (
    <Modal open onClose={() => onDone(null)} title={t('gossip.report.title')}>
      <div className="w-stack">
        {REPORT_REASONS.map(([value, key]) => (
          <button
            key={value}
            type="button"
            className="v-button v-button--secondary"
            disabled={report.isPending}
            onClick={() =>
              report.mutate(
                { id, reason: value },
                { onSuccess: () => onDone(t('gossip.report.thanks')) },
              )
            }
          >
            <span className="v-button__label">{t(key)}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/**
 * One feed item by type (the list and the story viewer).
 * @param {{ item: any, pending: boolean, onOpenEvent: (id: string) => void }} props
 */
export function FeedItem({ item, pending, onOpenEvent }) {
  if (item.type === 'event') return <FeedEventCard event={item.event} onOpen={onOpenEvent} />;
  if (item.type === 'gossip') return <FeedGossipCard post={item.gossip} pending={pending} />;
  return <FeedPostCard post={item.post} type={item.type} pending={pending} />;
}
