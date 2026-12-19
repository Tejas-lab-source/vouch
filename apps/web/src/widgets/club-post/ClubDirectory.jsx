// @ts-check
import {
  CLUB_SORTS,
  clubCategoryKey,
  isInviteCode,
  useClubCategories,
  useClubDirectory,
  useFollowedClubs,
  useRedeemClubInvite,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Badge, Button, EmptyState, Icon, Input, Skeleton, icons } from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { ClubLogo } from './PostCard.jsx';

/**
 * A club card: logo, name, category, followers, "Recruiting", a verified tick for a claimed
 * page, and "Claim this page" for an unclaimed one. Never names a member.
 * @param {{ club: any }} props
 */
function ClubCard({ club }) {
  return (
    <li className="w-club-card">
      <Link className="w-club-card__link" to={`/clubs/${club.slug}`}>
        <ClubLogo club={club} />
        <span className="w-club-card__name">
          {club.name}
          {club.verified ? (
            <span className="w-club-card__tick" role="img" aria-label={t('clubs.dir.verified')}>
              <Icon icon={icons.verified} size={16} />
            </span>
          ) : null}
        </span>
        <span className="w-muted">{t(clubCategoryKey(club.category))}</span>
        <span className="w-muted">{t('clubs.dir.followers', { count: club.followerCount })}</span>
        {club.recruiting ? <Badge tone="accent">{t('clubs.dir.recruiting')}</Badge> : null}
      </Link>
      {club.status === 'unclaimed' ? (
        <Link className="w-club-card__claim" to={`/clubs/${club.slug}`}>
          {t('clubs.dir.claim')}
        </Link>
      ) : null}
    </li>
  );
}

/** Join a club as an editor with an invite code from its admin. */
function InviteForm() {
  const [code, setCode] = useState('');
  const redeem = useRedeemClubInvite();
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  return (
    <form
      className="w-card w-stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!isInviteCode(code)) return setMessage(t('clubs.invite.invalid'));
        redeem.mutate(code.trim(), {
          onSuccess: (grant) => {
            setCode('');
            setMessage(t('clubs.invite.joined', { club: grant.club.name }));
          },
          onError: (error) =>
            setMessage(
              /** @type {any} */ (error)?.code === 'FORBIDDEN'
                ? t('clubs.invite.notAllowed')
                : t('clubs.invite.invalid'),
            ),
        });
      }}
    >
      <h2 className="w-subtitle">{t('clubs.invite.title')}</h2>
      <Input
        label={t('clubs.invite.label')}
        value={code}
        autoComplete="off"
        maxLength={9}
        onChange={(e) => setCode(e.target.value)}
      />
      <Button type="submit" variant="secondary" loading={redeem.isPending}>
        {t('clubs.invite.join')}
      </Button>
      {message ? (
        <p role="status" className="w-muted">
          {message}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Phase 26 (stage D): the club directory of my college — "Your clubs" first, then every club
 * of my campus (or all campuses), with category chips, search, sort and a Recruiting filter.
 */
export function ClubDirectory() {
  const categories = useClubCategories();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(/** @type {string | null} */ (null));
  const [sort, setSort] = useState(/** @type {(typeof CLUB_SORTS)[number]} */ ('popular'));
  const [recruiting, setRecruiting] = useState(false);
  const [allCampuses, setAllCampuses] = useState(false);
  const yours = useFollowedClubs();
  const list = useClubDirectory({
    q,
    category,
    sort,
    recruiting,
    campus: allCampuses ? 'all' : 'mine',
  });
  const followed = /** @type {any[]} */ (yours.data ?? []);

  return (
    <section className="w-stack" aria-label={t('clubs.dir.title')}>
      {followed.length > 0 ? (
        <>
          <h2 className="w-subtitle">{t('clubs.dir.yours')}</h2>
          <ul className="w-club-row">
            {followed.map((c) => (
              <li key={c.clubId}>
                <Link className="w-club-row__item" to={`/clubs/${c.clubId}`}>
                  <ClubLogo club={c} />
                  <span>{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Input
        label={t('clubs.dir.search')}
        type="search"
        value={q}
        maxLength={80}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="w-chips" role="group" aria-label={t('clubs.dir.categories')}>
        <button
          type="button"
          className="w-chip-button w-chip-toggle"
          aria-pressed={category === null}
          onClick={() => setCategory(null)}
        >
          {t('clubs.dir.allCategories')}
        </button>
        {categories.map(([c, labelKey]) => (
          <button
            key={c}
            type="button"
            className="w-chip-button w-chip-toggle"
            aria-pressed={category === c}
            onClick={() => setCategory(category === c ? null : c)}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>
      <div className="w-row w-wrap">
        <label className="w-row">
          <span>{t('clubs.dir.sort')}</span>
          <select
            className="w-select"
            value={sort}
            onChange={(e) => setSort(/** @type {any} */ (e.target.value))}
          >
            {CLUB_SORTS.map((s) => (
              <option key={s} value={s}>
                {t(`clubs.dir.sort.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="w-chip-button w-chip-toggle"
          aria-pressed={recruiting}
          onClick={() => setRecruiting(!recruiting)}
        >
          {t('clubs.dir.recruiting')}
        </button>
        <button
          type="button"
          className="w-chip-button w-chip-toggle"
          aria-pressed={allCampuses}
          onClick={() => setAllCampuses(!allCampuses)}
        >
          {t('clubs.dir.allCampuses')}
        </button>
      </div>
      {list.isPending ? (
        <div role="status" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton height={160} />
        </div>
      ) : null}
      {list.isError ? (
        <EmptyState
          title={t('common.error')}
          action={
            <Button variant="secondary" onClick={() => void list.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}
      {list.isSuccess && list.clubs.length === 0 ? (
        <EmptyState title={t('clubs.dir.empty')} />
      ) : null}
      <ul className="w-club-grid">
        {list.clubs.map((c) => (
          <ClubCard key={c.clubId} club={c} />
        ))}
      </ul>
      {list.hasNextPage ? (
        <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
          {t('college.hub.loadMore')}
        </Button>
      ) : null}
      <InviteForm />
    </section>
  );
}
