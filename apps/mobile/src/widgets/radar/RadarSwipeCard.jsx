// @ts-check
import { RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';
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
 * }} props
 */
export function RadarSwipeCard({ item, busy, failed, onAnswer, onGone }) {
  const { space } = useTheme();
  const { card } = item;
  const band = RADAR_BANDS.find((b) => b.band === item.band);
  return (
    <View style={{ gap: space[3] }}>
      <ProfileCard
        card={card}
        badges={
          band ? (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Chip>{t(band.labelKey)}</Chip>
              <Chip>
                {item.activity === 'now'
                  ? t('radar.card.activeNow')
                  : t('radar.card.activeRecently')}
              </Chip>
            </View>
          ) : null
        }
      />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <Button
            block
            variant="secondary"
            disabled={busy}
            title={t('radar.pass')}
            onPress={() => onAnswer('pass')}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button block loading={busy} title={t('radar.like')} onPress={() => onAnswer('like')} />
        </View>
      </View>
      <Text muted>{t('radar.swipe.hint')}</Text>
      {failed ? <Text accessibilityRole="alert">{t('radar.swipe.error')}</Text> : null}
      <CardSafetyActions
        user={{ userId: card.userId, name: card.name, photos: card.photos }}
        context="radar"
        onBlocked={onGone}
      />
    </View>
  );
}
