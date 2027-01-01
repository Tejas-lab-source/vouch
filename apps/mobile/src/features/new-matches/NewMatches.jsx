// @ts-check
import { freshMatches, useConversations, useLikesCount, useMatches } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Avatar, Button, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

/**
 * Phase 33 (Stage 4, `nav.simple.v1`): new matches at the top of Chats, so there is no separate
 * Matches tab. "See all" opens the Matches screen (likes and the full list), which still works.
 */
export function NewMatches() {
  const list = useMatches();
  const conversations = useConversations();
  const likes = useLikesCount();
  const router = useRouter();
  const { space, colors } = useTheme();
  const fresh = freshMatches(list.matches, conversations.conversations);
  if (fresh.length === 0 && !likes.data) return null;
  return (
    <View style={{ paddingHorizontal: space[3], marginBottom: space[3], gap: space[2] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text variant="h2">{t('matches.new')}</Text>
        <Button
          variant="ghost"
          compact
          title={t('simple.nav.seeAll')}
          onPress={() => router.push('/matches')}
        />
      </View>
      {fresh.length > 0 ? (
        <ScrollView horizontal contentContainerStyle={{ gap: space[3] }}>
          {fresh.map((m) => (
            <Pressable
              key={m.matchId}
              accessibilityRole="button"
              accessibilityLabel={t('matches.open', { name: m.user.name })}
              onPress={() => router.push(`/chat/${m.conversationId ?? m.matchId}`)}
              style={{ alignItems: 'center', minWidth: 72, gap: space[1] }}
            >
              <View
                style={{
                  padding: 3,
                  borderRadius: 40,
                  borderWidth: 2,
                  borderColor: colors.primary,
                }}
              >
                <Avatar
                  uri={m.user.photos.at(0)?.w400 ?? null}
                  alt=""
                  name={m.user.name}
                  size={64}
                />
              </View>
              <Text variant="caption">{m.user.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
