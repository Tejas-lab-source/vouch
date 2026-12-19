// @ts-check
import {
  clubCategoryKey,
  clubPageRights,
  clubPageTabs,
  handoverCandidates,
  useClubEvents,
  useClubHandover,
  useClubMemberActions,
  useClubMembers,
  useClubPosts,
  useClubTeam,
  useFollowClub,
  useMuteClub,
  usePinClubPost,
  useClubPageUpload,
  useSetClubNotify,
  useUpdateClubPage,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Badge, Button, Card, EmptyState, Flag, Icon, Input, Skeleton, icons } from '@vouch/ui-web';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ClaimClubForm } from '../../features/club-claim/ClaimClubForm.jsx';
import { ReportContentModal } from '../../features/content-report/ReportContentModal.jsx';
import { EventCard } from '../../features/events/EventCard.jsx';
import { EventDetail } from '../../features/events/EventDetail.jsx';
import { EventForm } from '../../features/events/EventForm.jsx';
import { ACCEPT_ATTRIBUTE } from '../../shared/lib/photo-io.js';
import { ClubLogo, PostCard, ShownLink } from '../../widgets/club-post/PostCard.jsx';

/** A busy region for a tab that is loading. @param {{ label: string }} props */
export function Loading({ label }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="w-stack">
      <Skeleton height={72} />
      <Skeleton height={72} />
    </div>
  );
}

/** A failed load with a retry button. @param {{ retry: () => unknown }} props */
export function Failed({ retry }) {
  return (
    <div role="alert" className="w-stack">
      <p className="v-field__error">{t('common.error')}</p>
      <Button variant="secondary" onClick={() => void retry()}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

/** @param {string} iso */
const dateOf = (iso) => new Date(iso).toLocaleDateString();

/** A post, with the club admin's pin control and the announcement style. @param {{ post: any, club: any, canPin: boolean }} props */
function ClubPost({ post, club, canPin }) {
  const pin = usePinClubPost();
  return (
    <div className={post.announcement ? 'w-announcement w-stack' : 'w-stack'}>
      {post.announcement ? <Badge tone="accent">{t('clubs.page.announcement')}</Badge> : null}
      <PostCard post={post} showClub={false} />
      {canPin ? (
        <Button
          variant="ghost"
          loading={pin.isPending}
          onClick={() =>
            pin.mutate({ clubId: club.clubId, postId: post.postId, pinned: !post.pinned })
          }
        >
          {post.pinned ? t('clubs.page.unpin') : t('clubs.page.pin')}
        </Button>
      ) : null}
    </div>
  );
}

/** @param {{ club: any, when: 'posts' | 'upcoming' | 'past', canPin?: boolean }} props */
function PostsList({ club, when, canPin = false }) {
  const posts = useClubPosts(club.clubId, /** @type {any} */ (when));
  if (posts.isPending) return <Loading label={t('common.loading')} />;
  if (posts.isError) return <Failed retry={posts.refetch} />;
  return (
    <div className="w-stack">
      {posts.isSuccess && posts.posts.length === 0 ? (
        <p className="w-muted">{t('club.empty')}</p>
      ) : null}
      {posts.posts.map((post) => (
        <ClubPost key={post.postId} post={post} club={club} canPin={canPin} />
      ))}
      {posts.hasNextPage ? (
        <Button variant="secondary" onClick={() => void posts.fetchNextPage()}>
          {t('feed.more')}
        </Button>
      ) : null}
    </div>
  );
}

/** First name, title and a verified badge (owner decision O5). @param {{ member: any }} props */
function TeamMember({ member }) {
  return (
    <li className="w-row">
      <strong>{member.firstName}</strong>
      {member.title ? <span className="w-muted">{member.title}</span> : null}
      <Badge tone="accent" label={t('clubs.page.team.verified')}>
        <Icon icon={icons.verified} size={16} />
      </Badge>
    </li>
  );
}

const TAB_KEYS = /** @type {Map<string, any>} */ (
  new Map(
    /** @type {const} */ ([
      ['posts', 'clubs.page.tab.posts'],
      ['events', 'clubs.page.tab.events'],
      ['team', 'clubs.page.tab.team'],
      ['about', 'clubs.page.tab.about'],
      ['manage', 'clubs.page.tab.manage'],
    ]),
  )
);

/** @param {{ club: any }} props */
function TeamTab({ club }) {
  const team = useClubTeam(club.clubId);
  if (team.isError) return <Failed retry={team.refetch} />;
  if (!team.data) return <Loading label={t('common.loading')} />;
  const { heads, editors, faculty } = /** @type {any} */ (team.data);
  if (heads.length + editors.length === 0 && !faculty) {
    return <p className="w-muted">{t('clubs.page.team.empty')}</p>;
  }
  return (
    <div className="w-stack">
      {heads.length > 0 ? (
        <section>
          <h2 className="w-subtitle">{t('clubs.page.team.heads')}</h2>
          <ul className="w-list">
            {heads.map((/** @type {any} */ m, /** @type {number} */ i) => (
              <TeamMember key={`h${i}`} member={m} />
            ))}
          </ul>
        </section>
      ) : null}
      {editors.length > 0 ? (
        <section>
          <h2 className="w-subtitle">{t('clubs.page.team.editors')}</h2>
          <ul className="w-list">
            {editors.map((/** @type {any} */ m, /** @type {number} */ i) => (
              <TeamMember key={`e${i}`} member={m} />
            ))}
          </ul>
        </section>
      ) : null}
      {faculty ? (
        <section>
          <h2 className="w-subtitle">{t('clubs.page.team.faculty')}</h2>
          <p>
            <strong>{faculty.name}</strong>
            {faculty.department ? ` · ${faculty.department}` : ''}
          </p>
        </section>
      ) : null}
    </div>
  );
}

/** @param {{ club: any }} props */
function AboutTab({ club }) {
  const page = club.page;
  return (
    <div className="w-stack">
      {club.about ? <p className="w-post__body">{club.about}</p> : null}
      {page.foundedYear ? (
        <p className="w-muted">{t('clubs.page.about.founded', { year: page.foundedYear })}</p>
      ) : null}
      <p>
        {page.recruiting ? t('clubs.page.about.recruiting') : t('clubs.page.about.notRecruiting')}
      </p>
      {page.howToJoin ? (
        <>
          <h2 className="w-subtitle">{t('clubs.page.about.howToJoin')}</h2>
          <p className="w-post__body">{page.howToJoin}</p>
        </>
      ) : null}
      {club.instagram || club.website ? (
        <ul className="w-post__links" aria-label={t('club.links')}>
          {club.instagram ? (
            <li>
              <ShownLink link={club.instagram} />
            </li>
          ) : null}
          {club.website ? (
            <li>
              <ShownLink link={club.website} />
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** Page details (club admins). @param {{ club: any }} props */
function PageForm({ club }) {
  const update = useUpdateClubPage();
  const [form, setForm] = useState({
    about: club.about ?? '',
    howToJoin: club.page.howToJoin ?? '',
    foundedYear: club.page.foundedYear ? String(club.page.foundedYear) : '',
    instagramUrl: club.instagram?.url ?? '',
    websiteUrl: club.website?.url ?? '',
    facultyName: club.page.faculty?.name ?? '',
    facultyDepartment: club.page.faculty?.department ?? '',
    recruiting: Boolean(club.page.recruiting),
  });
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  /** @param {keyof typeof form} key */
  const field = (key) => ({
    value: /** @type {string} */ (new Map(Object.entries(form)).get(key)),
    onChange: (/** @type {any} */ e) => setForm({ ...form, [key]: e.target.value }),
  });
  const orNull = (/** @type {string} */ v) => (v.trim() ? v.trim() : null);
  return (
    <form
      className="w-card w-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const year = Number(form.foundedYear);
        update.mutate(
          {
            clubId: club.clubId,
            details: {
              about: form.about.trim(),
              howToJoin: orNull(form.howToJoin),
              foundedYear: form.foundedYear.trim() && Number.isInteger(year) ? year : null,
              instagramUrl: orNull(form.instagramUrl),
              websiteUrl: orNull(form.websiteUrl),
              facultyName: orNull(form.facultyName),
              facultyDepartment: orNull(form.facultyDepartment),
              recruiting: form.recruiting,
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
      }}
    >
      <h2 className="w-subtitle">{t('clubs.page.edit.title')}</h2>
      <Input label={t('clubs.page.edit.about')} maxLength={1000} {...field('about')} />
      <Input label={t('clubs.page.edit.howToJoin')} maxLength={1000} {...field('howToJoin')} />
      <Input
        label={t('clubs.page.edit.founded')}
        inputMode="numeric"
        maxLength={4}
        {...field('foundedYear')}
      />
      <Input label={t('clubs.page.edit.instagram')} type="url" {...field('instagramUrl')} />
      <Input label={t('clubs.page.edit.website')} type="url" {...field('websiteUrl')} />
      <Input label={t('clubs.page.edit.facultyName')} maxLength={120} {...field('facultyName')} />
      <Input
        label={t('clubs.page.edit.facultyDept')}
        maxLength={120}
        {...field('facultyDepartment')}
      />
      <label className="w-row">
        <input
          type="checkbox"
          checked={form.recruiting}
          onChange={(e) => setForm({ ...form, recruiting: e.target.checked })}
        />
        <span>{t('clubs.page.edit.recruiting')}</span>
      </label>
      <Button type="submit" loading={update.isPending}>
        {t('clubs.page.edit.save')}
      </Button>
      {message ? (
        <p role="status" className="w-muted">
          {message}
        </p>
      ) : null}
    </form>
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
  const upload = useClubPageUpload(club.clubId);
  const update = useUpdateClubPage();
  const [status, setStatus] = useState(
    /** @type {{ key: string, alert?: boolean } | null} */ (null),
  );
  const pending = club.page.pendingImages ?? { logo: false, cover: false };
  const busy = upload.isPending || update.isPending;

  /** @param {'logo' | 'cover'} kind @param {File | undefined} file */
  const choose = (kind, file) => {
    if (!file) return;
    setStatus({ key: 'clubs.page.images.uploading' });
    upload.mutate(
      { purpose: kind === 'logo' ? 'club_logo' : 'club_cover', file },
      {
        onSuccess: (uploadId) =>
          update.mutate(
            {
              clubId: club.clubId,
              details: kind === 'logo' ? { logoUploadId: uploadId } : { coverUploadId: uploadId },
            },
            {
              onSuccess: (view) =>
                setStatus({
                  key: /** @type {any} */ (view)?.page?.pendingImages?.[
                    kind === 'logo' ? 'logo' : 'cover'
                  ]
                    ? 'clubs.page.images.waiting'
                    : 'clubs.page.images.saved',
                }),
              onError: (error) => setStatus({ key: imageError(error), alert: true }),
            },
          ),
        onError: (error) => setStatus({ key: imageError(error), alert: true }),
      },
    );
  };

  return (
    <section className="w-card w-stack" aria-labelledby="club-images-title">
      <h2 id="club-images-title" className="w-subtitle">
        {t('clubs.page.images.title')}
      </h2>
      <p className="w-muted">{t('clubs.page.images.help')}</p>
      <div className="w-row">
        <ClubLogo club={club} />
        <label className="w-stack">
          <span>{t('clubs.page.images.logo')}</span>
          <input
            type="file"
            accept={ACCEPT_ATTRIBUTE}
            aria-label={t('clubs.page.images.logoPick')}
            disabled={busy}
            onChange={(e) => choose('logo', e.target.files?.[0])}
          />
        </label>
      </div>
      {pending.logo ? <p className="w-muted">{t('clubs.page.images.waiting')}</p> : null}
      <div className="w-stack">
        <span>{t('clubs.page.images.cover')}</span>
        <p className="w-muted">{t('clubs.page.images.coverHelp')}</p>
        {club.page.cover ? (
          <img className="w-club-cover" src={club.page.cover.w400} alt="" />
        ) : null}
        <input
          type="file"
          accept={ACCEPT_ATTRIBUTE}
          aria-label={t('clubs.page.images.coverPick')}
          disabled={busy}
          onChange={(e) => choose('cover', e.target.files?.[0])}
        />
        {club.page.cover || pending.cover ? (
          <Button
            variant="secondary"
            type="button"
            disabled={busy}
            onClick={() =>
              update.mutate(
                { clubId: club.clubId, details: { coverUploadId: null } },
                {
                  onSuccess: () => setStatus({ key: 'clubs.page.images.saved' }),
                  onError: (error) => setStatus({ key: imageError(error), alert: true }),
                },
              )
            }
          >
            {t('clubs.page.images.coverRemove')}
          </Button>
        ) : null}
        {pending.cover ? <p className="w-muted">{t('clubs.page.images.waiting')}</p> : null}
      </div>
      {status ? (
        <p
          role={status.alert ? 'alert' : 'status'}
          className={status.alert ? undefined : 'w-muted'}
        >
          {tx(status.key)}
        </p>
      ) : null}
    </section>
  );
}

/** Members and invite codes (club admins). @param {{ club: any }} props */
function MembersPanel({ club }) {
  const members = useClubMembers(club.clubId);
  const actions = useClubMemberActions(club.clubId);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  if (!members.data) return null;
  const { members: list, invites, maxMembers } = /** @type {any} */ (members.data);
  /** @param {unknown} error */
  const failed = (error) =>
    setMessage(
      /** @type {any} */ (error)?.code === 'CLUB_POSTERS_FULL'
        ? t('clubs.members.full')
        : /** @type {any} */ (error)?.code === 'CONFLICT'
          ? t('clubs.members.lastAdmin')
          : t('common.error'),
    );
  return (
    <section className="w-card w-stack">
      <h2 className="w-subtitle">{t('clubs.members.title')}</h2>
      <p className="w-muted">
        {t('clubs.members.count', { count: list.length + invites.length, max: maxMembers })}
      </p>
      <ul className="w-list">
        {list.map((/** @type {any} */ m) => (
          <li key={m.memberId} className="w-row w-wrap">
            <strong>{m.me ? t('clubs.members.you') : m.firstName}</strong>
            <span className="w-muted">
              {m.role === 'admin' ? t('clubs.role.admin') : t('clubs.role.editor')}
              {m.title ? ` · ${m.title}` : ''}
            </span>
            <span className="w-muted">
              {t('clubs.members.expires', { date: dateOf(m.expiresAt) })}
            </span>
            {m.role === 'editor' ? (
              <Button
                variant="ghost"
                onClick={() => actions.renew.mutate(m.memberId, { onError: failed })}
              >
                {t('clubs.members.renew')}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              onClick={() => actions.remove.mutate(m.memberId, { onError: failed })}
            >
              {m.me ? t('clubs.members.leave') : t('clubs.members.remove')}
            </Button>
          </li>
        ))}
      </ul>
      {invites.length > 0 ? (
        <>
          <h3 className="w-subtitle">{t('clubs.members.openInvites')}</h3>
          <ul className="w-list">
            {invites.map((/** @type {any} */ i) => (
              <li key={i.inviteId} className="w-row w-wrap">
                <span>{i.title ?? t('clubs.role.editor')}</span>
                <span className="w-muted">
                  {t('clubs.members.expires', { date: dateOf(i.expiresAt) })}
                </span>
                <Button variant="ghost" onClick={() => actions.revoke.mutate(i.inviteId)}>
                  {t('clubs.members.cancel')}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <form
        className="w-stack"
        onSubmit={(e) => {
          e.preventDefault();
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
          );
        }}
      >
        <Input
          label={t('clubs.members.inviteTitle')}
          maxLength={60}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Button type="submit" variant="secondary" loading={actions.invite.isPending}>
          {t('clubs.members.invite')}
        </Button>
      </form>
      {message ? (
        <p role="status" className="w-muted">
          {message}
        </p>
      ) : null}
    </section>
  );
}

/** @param {{ clubId: string, when: 'upcoming' | 'past', onOpen: (id: string) => void }} props */
function ClubEventList({ clubId, when, onOpen }) {
  const list = useClubEvents(clubId, when);
  if (list.isLoading) return <Loading label={t('common.loading')} />;
  if (list.isError) return <Failed retry={list.refetch} />;
  if (list.events.length === 0) return <p className="w-muted">{t('clubs.events.none')}</p>;
  return (
    <ul className="w-list">
      {list.events.map((/** @type {any} */ e) => (
        <EventCard key={e.eventId} event={e} onOpen={onOpen} />
      ))}
      {list.hasNextPage ? (
        <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
          {t('feed.more')}
        </Button>
      ) : null}
    </ul>
  );
}

/**
 * Phase 26 (stage E): the club's events (Phase 23 events it hosts), upcoming and past, then its
 * event posts. Members create events for the club with the usual event form.
 * @param {{ club: any, canCreate: boolean }} props
 */
function EventsTab({ club, canCreate }) {
  const navigate = useNavigate();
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
        onManage={() => void navigate('/events')}
        onEdit={() => void navigate('/events')}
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
    <div className="w-stack">
      {canCreate ? (
        <Button variant="secondary" onClick={() => setView({ name: 'form' })}>
          {t('clubs.events.create')}
        </Button>
      ) : null}
      {notice ? (
        <p role="status" className="w-muted">
          {notice}
        </p>
      ) : null}
      <h2 className="w-subtitle">{t('clubs.events.upcoming')}</h2>
      <ClubEventList clubId={club.clubId} when="upcoming" onOpen={open} />
      <h2 className="w-subtitle">{t('clubs.events.past')}</h2>
      <ClubEventList clubId={club.clubId} when="past" onOpen={open} />
      <h2 className="w-subtitle">{t('clubs.events.posts')}</h2>
      <PostsList club={club} when="upcoming" />
      <PostsList club={club} when="past" />
    </div>
  );
}

/**
 * Phase 26 (stage E): hand the club to one of its editors (staff approve). I choose whether I
 * stay as an editor or leave.
 * @param {{ club: any }} props
 */
function HandoverPanel({ club }) {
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
    <section className="w-card w-stack" aria-labelledby="handover-title">
      <h2 id="handover-title" className="w-subtitle">
        {t('clubs.handover.title')}
      </h2>
      {open ? (
        <div className="w-row w-wrap">
          <p role="status">{t('clubs.handover.pending', { name: open.successor.firstName })}</p>
          <Button
            variant="ghost"
            loading={handover.cancel.isPending}
            onClick={() => handover.cancel.mutate()}
          >
            {t('clubs.handover.cancel')}
          </Button>
        </div>
      ) : candidates.length === 0 ? (
        <p className="w-muted">{t('clubs.handover.noEditors')}</p>
      ) : (
        <form
          className="w-stack"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            handover.nominate.mutate(
              { memberId, outgoing },
              { onError: () => setError(t('clubs.handover.failed')) },
            );
          }}
        >
          <p className="w-muted">{t('clubs.handover.intro')}</p>
          <label className="v-field">
            <span className="v-field__label">{t('clubs.handover.successor')}</span>
            <select
              className="v-input"
              value={memberId}
              required
              onChange={(e) => setMemberId(e.target.value)}
            >
              <option value="">{t('clubs.handover.choose')}</option>
              {candidates.map((/** @type {any} */ m) => (
                <option key={m.memberId} value={m.memberId}>
                  {m.firstName}
                  {m.title ? ` · ${m.title}` : ''}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="w-fieldset">
            <legend>{t('clubs.handover.outgoing')}</legend>
            {
              /** @type {const} */ (['editor', 'leave']).map((value) => (
                <label key={value} className="w-check">
                  <input
                    type="radio"
                    name="outgoing"
                    checked={outgoing === value}
                    onChange={() => setOutgoing(value)}
                  />
                  {value === 'editor' ? t('clubs.handover.stay') : t('clubs.handover.leave')}
                </label>
              ))
            }
          </fieldset>
          {error ? (
            <p role="alert" className="v-field__error">
              {error}
            </p>
          ) : null}
          <Button type="submit" variant="secondary" loading={handover.nominate.isPending}>
            {t('clubs.handover.send')}
          </Button>
        </form>
      )}
    </section>
  );
}

/**
 * Phase 26 (stage D): the club page with `clubs.v1` on — cover, logo, verified tick, counts,
 * Follow and the notification bell; tabs Posts, Events, Team, About (and Manage for club
 * admins). Posts never name their author; the Team tab shows first names and titles only.
 * @param {{ club: any }} props
 */
export function ClubPageV1({ club: c }) {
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
    <div className="w-page w-feed">
      <Card as="section" className="w-club w-stack">
        {page.cover ? <img className="w-club-cover" src={page.cover.w1080} alt="" /> : null}
        <header className="w-post__club">
          <ClubLogo club={c} />
          <div>
            <h1 className="w-title">
              {c.name}
              {page.verified ? (
                <span className="w-club-head__tick" role="img" aria-label={t('clubs.dir.verified')}>
                  <Icon icon={icons.verified} size={20} />
                </span>
              ) : null}
            </h1>
            <p className="w-muted">
              {t(clubCategoryKey(c.category))} · {c.collegeName ?? 'Vouch'}
            </p>
            <p className="w-club-stats w-muted">
              <span>{t('club.followers', { count: c.followerCount ?? 0 })}</span>
              <span>{t('clubs.page.posts', { count: page.postCount })}</span>
            </p>
          </div>
        </header>
        {c.about ? <p className="w-post__body">{c.about.split('\n')[0]}</p> : null}
        <div className="w-row w-wrap">
          <Button
            variant={c.following ? 'secondary' : 'primary'}
            aria-pressed={Boolean(c.following)}
            loading={follow.isPending}
            onClick={() =>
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
          >
            {c.following ? t('club.following') : t('club.follow')}
          </Button>
          {c.following ? (
            <Button
              variant="ghost"
              icon={icons.notifications}
              aria-pressed={page.notify}
              loading={notify.isPending}
              onClick={() => notify.mutate({ clubId: c.clubId, notify: !page.notify })}
            >
              {page.notify ? t('clubs.page.notifyOff') : t('clubs.page.notifyOn')}
            </Button>
          ) : null}
          {rights.post ? (
            <Link className="v-button v-button--secondary" to={`/club-posting/${c.clubId}`}>
              {t('clubs.page.newPost')}
            </Link>
          ) : null}
          <Button
            variant="ghost"
            loading={mute.isPending}
            onClick={() => mute.mutate({ clubId: c.clubId, muted: !c.muted })}
          >
            {c.muted ? t('feed.showClub') : t('feed.hideClub')}
          </Button>
          <Button variant="ghost" icon={Flag} onClick={() => setReporting(true)}>
            {t('feed.reportClub')}
          </Button>
        </div>
        {notice ? (
          <p role="status" className="w-muted">
            {notice}
          </p>
        ) : null}
      </Card>
      {rights.claim ? <ClaimClubForm club={c} /> : null}
      <div
        className="w-segmented"
        role="tablist"
        aria-label={c.name}
        onKeyDown={(e) => {
          // Arrow keys move between tabs (WAI-ARIA tabs pattern).
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (step === 0) return;
          e.preventDefault();
          const next = tabs.at((tabs.indexOf(tab) + step) % tabs.length) ?? 'posts';
          setTab(next);
          document.getElementById(`club-tab-${next}`)?.focus();
        }}
      >
        {tabs.map((value) => (
          <button
            key={value}
            id={`club-tab-${value}`}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-controls="club-tabpanel"
            tabIndex={tab === value ? 0 : -1}
            className={`w-segmented__item${tab === value ? ' w-segmented__item--on' : ''}`}
            onClick={() => setTab(value)}
          >
            {t(TAB_KEYS.get(value) ?? 'clubs.page.tab.posts')}
          </button>
        ))}
      </div>
      <div id="club-tabpanel" role="tabpanel" aria-labelledby={`club-tab-${tab}`} tabIndex={0}>
        {tab === 'posts' ? <PostsList club={c} when="posts" canPin={rights.pin} /> : null}
        {tab === 'events' ? <EventsTab club={c} canCreate={rights.post} /> : null}
        {tab === 'team' ? <TeamTab club={c} /> : null}
        {tab === 'about' ? <AboutTab club={c} /> : null}
        {tab === 'manage' && rights.manage ? (
          <div className="w-stack">
            <PageImages club={c} />
            <PageForm club={c} />
            <MembersPanel club={c} />
            <HandoverPanel club={c} />
          </div>
        ) : null}
      </div>
      {reporting ? (
        <ReportContentModal
          open
          onClose={() => setReporting(false)}
          targetType="club"
          targetId={c.clubId}
        />
      ) : null}
    </div>
  );
}

/** A suspended or missing club page. */
export function ClubUnavailable() {
  return <EmptyState title={t('clubs.page.unavailable')} />;
}
