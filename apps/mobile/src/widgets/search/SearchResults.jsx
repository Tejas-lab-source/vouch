// @ts-check
import { useSearchLike } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Chip, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';

/**
 * The results of one page. The only action is Like (always answered "ok"; shown as "Liked" at
 * once). A match opens the chat. Never a count, a rank or a reason.
 * @param {{ results: any[] }} props
 */
export function SearchResults({ results }) {
  const like = useSearchLike();
  const router = useRouter();
  const { space } = useTheme();
  const [liked, setLiked] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ gap: space[4] }} accessibilityLabel={t('search.results.title')}>
      {results.map((item) => {
        const { card } = item;
        const done = item.relation === 'liked' || liked.has(card.userId);
        return (
          <View key={card.userId} style={{ gap: space[2] }}>
            <ProfileCard
              card={card}
              badges={
                item.gradYear ? <Chip>{t('search.batch', { year: item.gradYear })}</Chip> : null
              }
            />
            {item.relation === 'matched' && item.matchId ? (
              <Button
                block
                title={t('search.matched')}
                onPress={() => router.push(`/chat/${item.matchId}`)}
              />
            ) : (
              <>
                <Button
                  block
                  disabled={done}
                  loading={like.isPending && like.variables === card.userId}
                  title={done ? t('search.liked') : t('search.like')}
                  onPress={() => {
                    setFailed(false);
                    like.mutate(card.userId, {
                      onSuccess: () => setLiked(new Set([...liked, card.userId])),
                      onError: () => setFailed(true),
                    });
                  }}
                />
                {done ? null : <Text muted>{t('search.like.hint')}</Text>}
              </>
            )}
            <CardSafetyActions
              user={{ userId: card.userId, name: card.name, photos: card.photos }}
              context="profile"
            />
          </View>
        );
      })}
      {failed ? <Text accessibilityRole="alert">{t('search.like.failed')}</Text> : null}
    </View>
  );
}
