// @ts-check
import { clubPlaceholderLogo, tokenCssVar } from '@vouch/domain';
import { eventWhen, postShareUrl, useInterest, useMuteClub } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Badge,
  Bell,
  Button,
  Card,
  Flag,
  Icon,
  ImageGrid,
  Modal,
  SendHorizontal,
  Toast,
} from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { ReportContentModal } from '../../features/content-report/ReportContentModal.jsx';

/**
 * The club's logo or, without one, its generated placeholder (Phase 26 follow-up): up to two
 * initials on its category's night-theme colour. The real logo replaces it once uploaded.
 * @param {{ club: { name: string, category?: string | null, logo?: { w400: string } | null } }} props
 */
export function ClubLogo({ club }) {
  if (club.logo) {
    return <img className="w-club__logo" src={club.logo.w400} alt="" width={40} height={40} />;
  }
  const placeholder = clubPlaceholderLogo(club);
  return (
    <span
      className="w-club__logo w-club__logo--initial"
      aria-hidden="true"
      data-placeholder={placeholder.initials}
      style={{
        background: tokenCssVar(placeholder.background),
        color: tokenCssVar(placeholder.foreground),
      }}
    >
      {placeholder.initials}
    </span>
  );
}

/**
 * A link with its domain shown next to it (owner rule: users always see where a link goes).
 * @param {{ link: { url: string, host: string }, label?: string }} props
 */
export function ShownLink({ link, label }) {
  return (
    <a className="w-post__link" href={link.url} target="_blank" rel="noopener noreferrer nofollow">
      {label ?? link.url} <span className="w-muted">({link.host})</span>
    </a>
  );
}

/**
 * One club post in the feed, a club page or a shared link. It shows the club, never a person;
 * there are no comments or messages. Actions: Interested/Save, Share, Hide this club, Report.
 * @param {{ post: any, showClub?: boolean }} props
 */
export function PostCard({ post, showClub = true }) {
  const interest = useInterest();
  const mute = useMuteClub();
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(/** @type {null | 'post' | 'club'} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const club = post.club;
  const event = post.event;
  const images = post.images.map((/** @type {any} */ image, /** @type {number} */ i) => ({
    src400: image.w400,
    src1080: image.w1080,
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

  return (
    <Card as="article" className="w-post" aria-labelledby={`post-${post.postId}`}>
      {showClub ? (
        <header className="w-post__club">
          <ClubLogo club={club} />
          <div>
            <Link to={`/clubs/${club.clubId}`} className="w-post__club-name">
              {club.name}
            </Link>
            {club.official ? <Badge tone="accent">{t('feed.official')}</Badge> : null}
            <p className="w-muted">
              {club.collegeName ?? 'Vouch'}
              {post.audience === 'college' && club.collegeName
                ? ` · ${t('feed.collegeOnly', { college: club.collegeName })}`
                : ''}
            </p>
          </div>
          {post.pinned ? <Badge>{t('feed.pinned')}</Badge> : null}
        </header>
      ) : null}
      {event ? (
        <div className="w-post__event">
          <h3 id={`post-${post.postId}`} className="w-post__title">
            {event.title}
            {post.ended ? <Badge>{t('feed.ended')}</Badge> : null}
          </h3>
          <p>{eventWhen(event)}</p>
          {event.venue || event.city ? (
            <p className="w-muted">{[event.venue, event.city].filter(Boolean).join(', ')}</p>
          ) : null}
          {event.registration ? (
            <p>
              <ShownLink link={event.registration} label={t('feed.event.register')} />
              <br />
              <small className="w-muted">
                {t('feed.event.linkNotice', { host: event.registration.host })}
              </small>
            </p>
          ) : null}
        </div>
      ) : (
        <h3 id={`post-${post.postId}`} className="v-visually-hidden">
          {club.name}
        </h3>
      )}
      <p className="w-post__body">{post.body}</p>
      {post.links.length > 0 ? (
        <ul className="w-post__links">
          {post.links.map((/** @type {any} */ link) => (
            <li key={link.url}>
              <ShownLink link={link} />
            </li>
          ))}
        </ul>
      ) : null}
      {images.length > 0 ? <ImageGrid images={images} label={club.name} /> : null}
      <footer className="w-post__actions">
        <Button
          variant={post.interested ? 'primary' : 'secondary'}
          icon={Bell}
          aria-pressed={post.interested}
          onClick={() => interest.mutate({ postId: post.postId, interested: !post.interested })}
        >
          {post.kind === 'event'
            ? t('feed.interested')
            : post.interested
              ? t('feed.savedLabel')
              : t('feed.save')}
        </Button>
        {post.interestCount > 0 ? (
          <span className="w-muted">
            {t('feed.interestedCount', { count: post.interestCount })}
          </span>
        ) : null}
        <Button variant="ghost" icon={SendHorizontal} onClick={() => void share()}>
          {t('feed.share')}
        </Button>
        <Button variant="ghost" aria-label={t('feed.more.actions')} onClick={() => setMenu(true)}>
          •••
        </Button>
        {post.editedAt ? <small className="w-muted">{t('feed.edited')}</small> : null}
      </footer>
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
    </Card>
  );
}
