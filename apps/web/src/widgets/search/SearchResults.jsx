// @ts-check
import { useSearchLike } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip } from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';

/**
 * The results of one page. The only action is Like (always answered "ok"; shown as "Liked" at
 * once). A match opens the chat. Never a count, a rank or a reason.
 * @param {{ results: any[] }} props
 */
export function SearchResults({ results }) {
  const like = useSearchLike();
  const [liked, setLiked] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const [failed, setFailed] = useState(false);
  return (
    <ul className="w-list" aria-label={t('search.results.title')}>
      {results.map((item) => {
        const { card } = item;
        const done = item.relation === 'liked' || liked.has(card.userId);
        return (
          <li key={card.userId} className="w-stack">
            <ProfileCard
              card={card}
              headingLevel={3}
              badges={
                item.gradYear ? <Chip>{t('search.batch', { year: item.gradYear })}</Chip> : null
              }
            />
            {item.relation === 'matched' && item.matchId ? (
              <Link
                className="v-button v-button--primary v-button--block"
                to={`/chats/${item.matchId}`}
              >
                {t('search.matched')}
              </Link>
            ) : (
              <>
                <Button
                  block
                  disabled={done}
                  loading={like.isPending && like.variables === card.userId}
                  onClick={() => {
                    setFailed(false);
                    like.mutate(card.userId, {
                      onSuccess: () => setLiked(new Set([...liked, card.userId])),
                      onError: () => setFailed(true),
                    });
                  }}
                >
                  {done ? t('search.liked') : t('search.like')}
                </Button>
                {done ? null : <p className="w-muted">{t('search.like.hint')}</p>}
              </>
            )}
            <CardSafetyActions
              user={{ userId: card.userId, name: card.name }}
              context="profile"
              photoCount={card.photos.length}
            />
          </li>
        );
      })}
      {failed ? <p role="alert">{t('search.like.failed')}</p> : null}
    </ul>
  );
}
