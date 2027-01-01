// @ts-check
import { sharedLabel, sharedThings, useMatches, useMyProfile } from '@vouch/features-core';
import { catalogLabel, t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/**
 * Phase 33 (Stage 5, `chat.starters.v1`): one or two things you both have, from what their card
 * shows you (never a hidden or private field).
 * @param {{ user: import('@vouch/features-core').ProfileCard | null }} props
 */
export function SharedThings({ user }) {
  const me = useMyProfile();
  const { space } = useTheme();
  const shared = sharedThings(me.data, user);
  if (shared.length === 0) return null;
  return (
    <View style={{ paddingHorizontal: space[3], paddingVertical: space[1] }}>
      <Text variant="caption" muted>
        {`${t('simple.shared.title')}: ${shared.map(sharedLabel).join(' · ')}`}
      </Text>
    </View>
  );
}

/**
 * Phase 33 (Stage 5, `likes.target.v1`): "Asha liked your photo", after a match only.
 * @param {{ conversationId: string, user: import('@vouch/features-core').ProfileCard | null }} props
 */
export function LikedYou({ conversationId, user }) {
  const matches = useMatches();
  const { space } = useTheme();
  const item = matches.matches.find((m) => m.conversationId === conversationId)?.likedItem;
  if (!item || !user) return null;
  const text =
    item.kind === 'prompt'
      ? t('simple.likedYour.prompt', {
          name: user.name,
          prompt: catalogLabel('prompt', item.promptId),
        })
      : t('simple.likedYour.photo', { name: user.name });
  return (
    <View style={{ paddingHorizontal: space[3], paddingVertical: space[1] }}>
      <Text variant="caption" muted>
        {text}
      </Text>
    </View>
  );
}
