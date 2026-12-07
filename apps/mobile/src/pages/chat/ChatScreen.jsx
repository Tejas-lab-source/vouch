// @ts-check
import { useConversations } from '@vouch/features-core';
import { Avatar, Text, useTheme } from '@vouch/ui-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';
import { clearConversationNotifications } from '../../shared/lib/push.js';
import { useScreenshotProtection } from '../../shared/lib/screen-capture.js';
import { ScreenshotWarning } from '../../shared/ui/ScreenshotWarning.jsx';
import { ConversationView } from '../../widgets/conversation/ConversationView.jsx';

/** `/chat/[id]`: the conversation, with report and block in the header. */
export function ChatScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { id = '' } = useLocalSearchParams();
  const conversationId = String(id);
  const list = useConversations();
  const summary = list.conversations.find((c) => c.conversationId === conversationId) ?? null;
  // Phase 15A: no screenshots of a chat (iOS: a warning after one); their message numbers for
  // a report from the header.
  const screenshot = useScreenshotProtection('chat');
  const [theirSeqs, setTheirSeqs] = useState(/** @type {number[]} */ ([]));
  const [reportRequest, setReportRequest] = useState(/** @type {{ seq: number } | null} */ (null));
  // Opening a conversation clears its notifications.
  useEffect(() => {
    void clearConversationNotifications(conversationId);
  }, [conversationId]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['bottom']}>
      <Stack.Screen
        options={{
          headerShown: true,
          title: summary?.user.name ?? '',
          headerStyle: { backgroundColor: colors.surface },
          headerTitle: () =>
            summary ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Avatar
                  uri={summary.user.photos.at(0)?.w400 ?? null}
                  alt=""
                  name={summary.user.name}
                  size={36}
                />
                <Text variant="label" accessibilityRole="header">
                  {summary.user.name}
                </Text>
              </View>
            ) : null,
          headerRight: () =>
            summary ? (
              <CardSafetyActions
                compact
                user={summary.user}
                context="chat"
                conversationId={conversationId}
                recentSeqs={theirSeqs}
                openRequest={reportRequest}
                onBlocked={() => router.replace('/(tabs)/chats')}
              />
            ) : null,
        }}
      />
      <ScreenshotWarning {...screenshot} />
      <View style={{ flex: 1 }}>
        <ConversationView
          conversationId={conversationId}
          closed={summary?.closed ?? false}
          onTheirSeqs={setTheirSeqs}
          onReportCard={(seq) => setReportRequest({ seq })}
        />
      </View>
    </SafeAreaView>
  );
}
