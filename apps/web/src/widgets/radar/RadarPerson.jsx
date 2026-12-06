// @ts-check
import { useWave } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip, Modal } from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';
import { RADAR_BANDS } from '@vouch/features-core';

/**
 * A person from Radar: their card with the band and "Active recently", and Wave (or "Matched ·
 * Open chat" for a match), Report and Block. After a tap Wave reads "Waved" at once; the server
 * always answers ok and tells the other person nothing unless they wave back.
 * @param {{ item: any | null, waved: ReadonlySet<string>, onWaved: (userId: string) => void, onClose: () => void, onGone: () => void }} props
 */
export function RadarPerson({ item, waved, onWaved, onClose, onGone }) {
  const wave = useWave();
  const [failed, setFailed] = useState(false);
  if (!item) return null;
  const { card } = item;
  const band = RADAR_BANDS.find((b) => b.band === item.band);
  const done = waved.has(card.userId);
  return (
    <Modal open onClose={onClose} title={card.name}>
      <ProfileCard
        card={card}
        headingLevel={3}
        badges={
          <>
            <Chip>{band ? t(band.labelKey) : ''}</Chip>
            <Chip>
              {item.activity === 'now' ? t('radar.card.activeNow') : t('radar.card.activeRecently')}
            </Chip>
          </>
        }
      />
      <div className="w-stack">
        {item.relation === 'matched' && item.matchId ? (
          <Link
            className="v-button v-button--primary v-button--block"
            to={`/chats/${item.matchId}`}
          >
            {t('radar.matched')}
          </Link>
        ) : (
          <>
            <Button
              block
              disabled={done}
              loading={wave.isPending}
              onClick={() => {
                setFailed(false);
                wave.mutate(card.userId, {
                  onSuccess: () => onWaved(card.userId),
                  onError: () => setFailed(true),
                });
              }}
            >
              {done ? t('radar.waved') : t('radar.wave')}
            </Button>
            <p className="w-muted">{t('radar.wave.hint')}</p>
            {failed ? <p role="alert">{t('radar.state.error')}</p> : null}
          </>
        )}
        <CardSafetyActions
          user={{ userId: card.userId, name: card.name }}
          context="radar"
          photoCount={card.photos.length}
          onBlocked={onGone}
        />
      </div>
    </Modal>
  );
}
