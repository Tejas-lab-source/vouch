// @ts-check
import { useRadarLikes, useRadarSwipe } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Avatar, Button, ListItem, Modal } from '@vouch/ui-web';
import { useState } from 'react';
import { RadarMatchModal } from './RadarMatchModal.jsx';
import { RadarSwipeCard } from './RadarSwipeCard.jsx';

/**
 * Phase 29 (ADR 0136, D1): people who liked me on Radar, shown only in Matches (a lazy part of
 * the Radar feature, so it is there only while `radar.v1` is on). No time or place is shown.
 */
export function RadarLikes() {
  const likes = useRadarLikes();
  const swipe = useRadarSwipe();
  const [open, setOpen] = useState(/** @type {{ card: any } | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [match, setMatch] = useState(
    /** @type {{ matchId: string, name: string } | null} */ (null),
  );
  if (likes.likes.length === 0) return null;
  /** @param {'like' | 'pass'} direction */
  const answer = (direction) => {
    if (!open) return;
    const { card } = open;
    setFailed(false);
    swipe.mutate(
      { targetId: card.userId, direction },
      {
        onSuccess: (result) => {
          setOpen(null);
          if (result.matched && result.matchId)
            setMatch({ matchId: result.matchId, name: card.name });
        },
        onError: () => setFailed(true),
      },
    );
  };
  return (
    <section className="w-stack" aria-labelledby="radar-likes">
      <h2 id="radar-likes" className="w-subtitle">
        {t('radar.likes.title')}
      </h2>
      <p className="w-muted">{t('radar.likes.hint')}</p>
      <ul className="w-list">
        {likes.likes.map((like) => (
          <li key={like.card.userId}>
            <ListItem
              leading={
                <Avatar src={like.card.photos.at(0)?.w400 ?? null} alt="" name={like.card.name} />
              }
              title={like.card.name}
              subtitle={String(like.card.age)}
              onClick={() => {
                setFailed(false);
                setOpen(like);
              }}
            />
          </li>
        ))}
      </ul>
      {likes.hasNextPage ? (
        <Button
          variant="secondary"
          loading={likes.isFetchingNextPage}
          onClick={() => void likes.fetchNextPage()}
        >
          {t('radar.likes.more')}
        </Button>
      ) : null}
      {open ? (
        <Modal open onClose={() => setOpen(null)} title={open.card.name}>
          <RadarSwipeCard
            item={open}
            busy={swipe.isPending}
            failed={failed}
            onAnswer={answer}
            onGone={() => {
              setOpen(null);
              void likes.refetch();
            }}
          />
        </Modal>
      ) : null}
      <RadarMatchModal match={match} onClose={() => setMatch(null)} />
    </section>
  );
}
