// @ts-check
import { sharedThings, starterMessages, useMyProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/**
 * Phase 33 (Stage 5, `chat.starters.v1`): 3–4 tap-to-send first messages while the chat is
 * empty; each is sent as a normal message, so every chat check applies.
 * @param {{ user: import('@vouch/features-core').ProfileCard | null, empty: boolean, onSend: (body: string) => unknown }} props
 */
export function ChatStarters({ user, empty, onSend }) {
  const me = useMyProfile();
  const { space } = useTheme();
  if (!empty || !user) return null;
  const starters = starterMessages(sharedThings(me.data, user), user);
  return (
    <View style={{ paddingHorizontal: space[3], gap: space[2] }}>
      <Text variant="caption" muted>
        {t('simple.starter.title')}
      </Text>
      {starters.map((s) => (
        <Button
          key={s.id}
          variant="secondary"
          compact
          title={s.text}
          accessibilityLabel={t('simple.starter.send', { text: s.text })}
          onPress={() => void onSend(s.text)}
        />
      ))}
    </View>
  );
}
