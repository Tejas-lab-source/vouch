// @ts-check
import { useRadarEnabled, useRadarLikes, useRadarSwipe } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Avatar, Button, ListItem, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useShowMatch } from '../../features/match-moment/MatchMoment.jsx';
import { RadarSwipeCard } from './RadarSwipeCard.jsx';

/**
 * Phase 29 (ADR 0136, D1): people who liked me on Radar, in Matches only. No time or place is
 * shown. Opening one gives the full card with Like and Pass. Hidden while Radar is off for me.
 * @param {{ focus?: boolean }} props  `focus` (from a "Someone liked you" push) opens the list.
 */
export function RadarLikes({ focus = false }) {
  const { space } = useTheme();
  const enabled = useRadarEnabled();
  const likes = useRadarLikes({ enabled });
  const swipe = useRadarSwipe();
  const [open, setOpen] = useState(/** @type {{ card: any } | null} */ (null));
  const [failed, setFailed] = useState(false);
  // A match opens the app's match moment (shown once, also for the `match.new` event).
  const showMatch = useShowMatch();
  if (!enabled) return null;
  if (likes.likes.length === 0 && !focus) return null;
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
            showMatch({ matchId: result.matchId, conversationId: result.matchId, user: card });
        },
        onError: () => setFailed(true),
      },
    );
  };
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="h3" accessibilityRole="header">
        {t('radar.likes.title')}
      </Text>
      <Text muted>{t('radar.likes.hint')}</Text>
      {likes.likes.length === 0 ? <Text muted>{t('radar.likes.empty')}</Text> : null}
      {likes.likes.map((like) => (
        <ListItem
          key={like.card.userId}
          leading={
            <Avatar
              uri={like.card.photos?.at(0)?.w400 ?? null}
              alt=""
              name={like.card.name}
              size={40}
            />
          }
          title={like.card.name}
          subtitle={like.card.age ? String(like.card.age) : undefined}
          onPress={() => {
            setFailed(false);
            setOpen(like);
          }}
        />
      ))}
      {likes.hasNextPage ? (
        <Button
          variant="secondary"
          loading={likes.isFetchingNextPage}
          title={t('radar.likes.more')}
          onPress={() => void likes.fetchNextPage()}
        />
      ) : null}
      {open ? (
        <Sheet open onClose={() => setOpen(null)} title={open.card.name}>
          <ScrollView>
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
          </ScrollView>
        </Sheet>
      ) : null}
    </View>
  );
}
