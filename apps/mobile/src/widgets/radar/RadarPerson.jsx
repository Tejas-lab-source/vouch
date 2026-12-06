// @ts-check
import { RADAR_BANDS, useWave } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';

/**
 * A person from Radar: card with band and "Active recently", Wave (shows "Waved" at once) or
 * "Matched · Open chat", plus Report and Block.
 * @param {{ item: any | null, waved: ReadonlySet<string>, onWaved: (userId: string) => void, onClose: () => void, onGone: () => void }} props
 */
export function RadarPerson({ item, waved, onWaved, onClose, onGone }) {
  const wave = useWave();
  const router = useRouter();
  const { space } = useTheme();
  const [failed, setFailed] = useState(false);
  if (!item) return null;
  const { card } = item;
  const band = RADAR_BANDS.find((b) => b.band === item.band);
  const done = waved.has(card.userId);
  return (
    <Sheet open onClose={onClose} title={card.name}>
      <ScrollView contentContainerStyle={{ gap: space[3] }}>
        <ProfileCard
          card={card}
          badges={
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Chip>{band ? t(band.labelKey) : ''}</Chip>
              <Chip>
                {item.activity === 'now'
                  ? t('radar.card.activeNow')
                  : t('radar.card.activeRecently')}
              </Chip>
            </View>
          }
        />
        {item.relation === 'matched' && item.matchId ? (
          <Button
            block
            title={t('radar.matched')}
            onPress={() => {
              onClose();
              router.push(`/chat/${item.matchId}`);
            }}
          />
        ) : (
          <>
            <Button
              block
              disabled={done}
              loading={wave.isPending}
              title={done ? t('radar.waved') : t('radar.wave')}
              onPress={() => {
                setFailed(false);
                wave.mutate(card.userId, {
                  onSuccess: () => onWaved(card.userId),
                  onError: () => setFailed(true),
                });
              }}
            />
            <Text muted>{t('radar.wave.hint')}</Text>
            {failed ? <Text accessibilityRole="alert">{t('radar.state.error')}</Text> : null}
          </>
        )}
        <CardSafetyActions
          user={{ userId: card.userId, name: card.name, photos: card.photos }}
          context="radar"
          onBlocked={onGone}
        />
      </ScrollView>
    </Sheet>
  );
}
