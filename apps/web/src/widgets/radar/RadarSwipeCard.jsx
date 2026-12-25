// @ts-check
import { RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip } from '@vouch/ui-web';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';

/**
 * Phase 29 (ADR 0136): one person from Start Searching (with their band) or from Incoming Likes
 * (no band, no time, no place), with Pass and Like, then Report and Block.
 * @param {{
 *   item: { card: any, band?: string, activity?: string },
 *   busy: boolean,
 *   failed: boolean,
 *   onAnswer: (direction: 'like' | 'pass') => void,
 *   onGone: () => void,
 *   headingLevel?: 2 | 3,
 * }} props
 */
export function RadarSwipeCard({ item, busy, failed, onAnswer, onGone, headingLevel = 3 }) {
  const { card } = item;
  const band = RADAR_BANDS.find((b) => b.band === item.band);
  return (
    <div className="w-stack">
      <ProfileCard
        card={card}
        headingLevel={headingLevel}
        badges={
          band ? (
            <>
              <Chip>{t(band.labelKey)}</Chip>
              <Chip>
                {item.activity === 'now'
                  ? t('radar.card.activeNow')
                  : t('radar.card.activeRecently')}
              </Chip>
            </>
          ) : null
        }
      />
      <div className="w-row">
        <Button variant="secondary" disabled={busy} onClick={() => onAnswer('pass')}>
          {t('radar.pass')}
        </Button>
        <Button loading={busy} onClick={() => onAnswer('like')}>
          {t('radar.like')}
        </Button>
      </div>
      <p className="w-muted">{t('radar.swipe.hint')}</p>
      {failed ? <p role="alert">{t('radar.swipe.error')}</p> : null}
      <CardSafetyActions
        user={{ userId: card.userId, name: card.name }}
        context="radar"
        photoCount={card.photos.length}
        onBlocked={onGone}
      />
    </div>
  );
}
