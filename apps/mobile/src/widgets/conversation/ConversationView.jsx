// @ts-check
import { chatSafetyTip } from '@vouch/domain';
import {
  Slot,
  useConversations,
  useMarkRead,
  useMessages,
  useSendMessage,
  useSlotItems,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Icon, Lock, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useEffect, useMemo, useState } from 'react';
import { AppState, FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';
import { TextMessage } from '../../entities/message/TextMessage.jsx';
import { Composer } from '../../features/composer/Composer.jsx';

/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const STATE = new Map([
  ['sending', 'chat.state.sending'],
  ['sent', 'chat.state.sent'],
  ['delivered', 'chat.state.delivered'],
  ['read', 'chat.state.read'],
  ['failed', 'chat.state.failed'],
]);

/** Whether the app is in the foreground (read receipts only while it is). */
function useForeground() {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/**
 * One conversation: an inverted FlatList (virtualised; newest at the bottom), date separators,
 * my messages' states, older pages on reaching the top, the closed state and the composer.
 * Phase 15A: a safety tip under their messages; `onTheirSeqs` gets their message numbers
 * (offered when reporting from the chat header).
 * @param {{ conversationId: string, closed?: boolean, onTheirSeqs?: (seqs: number[]) => void, onReportCard?: (seq: number) => void }} props
 */
export function ConversationView({ conversationId, closed = false, onTheirSeqs, onReportCard }) {
  const { colors, space, radius } = useTheme();
  const chat = useMessages(conversationId);
  const { send, retry } = useSendMessage(conversationId);
  // Phase 33 (Stage 5): who this chat is with, for shared things and starters.
  const peer =
    useConversations().conversations.find((c) => c.conversationId === conversationId)?.user ?? null;
  useMarkRead(conversationId, chat.messages, useForeground());
  const renderers = useSlotItems('chat.messageRenderers');
  const byKind = useMemo(
    () => new Map(renderers.map((i) => [/** @type {string} */ (i.props?.kind), i.component])),
    [renderers],
  );

  const rows = useMemo(() => {
    /** @type {any[]} */
    const out = [];
    let day = '';
    for (const m of chat.messages) {
      const d = m.createdAt.slice(0, 10);
      if (d !== day) {
        out.push({
          type: 'day',
          key: `day-${d}`,
          label: new Date(m.createdAt).toLocaleDateString(),
        });
        day = d;
      }
      out.push({
        type: 'message',
        key: `m-${m.seq}`,
        message: m,
        mine: m.senderId === chat.me,
        state: chat.stateOf(m),
      });
    }
    for (const o of chat.outgoing)
      out.push({ type: 'outgoing', key: `o-${o.clientMsgId}`, outgoing: o });
    return out.reverse(); // inverted list: newest first
  }, [chat]);
  // Keyed on the numbers themselves: `chat` is a new object on every render, and the parent
  // keeps this list in state, so a new array each time would re-render it without end.
  const theirSeqsKey = chat.messages
    .filter((m) => m.senderId !== chat.me)
    .map((m) => m.seq)
    .join(',');
  const theirSeqs = useMemo(
    () => (theirSeqsKey ? theirSeqsKey.split(',').map(Number) : []),
    [theirSeqsKey],
  );
  useEffect(() => {
    onTheirSeqs?.(theirSeqs);
  }, [onTheirSeqs, theirSeqs]);

  if (chat.isLoading && chat.messages.length === 0) return <Skeleton height={48} />;
  if (chat.isError && chat.messages.length === 0) return <EmptyState title={t('chat.notFound')} />;
  const ended = chat.closed ?? (closed ? 'unmatched' : null);

  /** @param {{ item: any }} props */
  const renderItem = ({ item }) => {
    if (item.type === 'day') {
      return (
        <View
          style={{
            alignSelf: 'center',
            marginVertical: space[2],
            paddingHorizontal: space[3],
            paddingVertical: 2,
            borderRadius: radius.pill,
            backgroundColor: colors.surfaceMuted,
          }}
        >
          <Text variant="caption" color={colors.textSubtle} accessibilityRole="header">
            {item.label}
          </Text>
        </View>
      );
    }
    const mine = item.type === 'outgoing' || item.mine;
    const Renderer =
      item.type === 'message' ? (byKind.get(item.message.kind) ?? TextMessage) : TextMessage;
    const state = item.type === 'outgoing' ? item.outgoing.state : item.state;
    return (
      <View
        style={{
          alignSelf: mine ? 'flex-end' : 'flex-start',
          maxWidth: '78%',
          marginVertical: space[1],
          paddingVertical: space[2],
          paddingHorizontal: space[3],
          borderRadius: radius.bubble,
          // Phase 28: flat bubbles, the tail corner 4 px; theirs on surfaceMuted.
          borderBottomRightRadius: mine ? 4 : radius.bubble,
          borderBottomLeftRadius: mine ? radius.bubble : 4,
          backgroundColor: mine ? colors.primary : colors.surfaceMuted,
        }}
      >
        <Renderer
          message={item.type === 'outgoing' ? item.outgoing : item.message}
          mine={mine}
          onReport={onReportCard}
        />
        {(() => {
          const tip =
            item.type === 'message' && !mine && item.message.kind === 'text'
              ? chatSafetyTip(item.message.body ?? '')
              : null;
          return tip ? (
            <Text
              variant="caption"
              color={colors.warningText}
              accessibilityRole="text"
              style={{
                marginTop: space[1],
                padding: space[1],
                borderRadius: radius.input,
                backgroundColor: colors.warningSoft,
              }}
            >
              {t(tip)}
            </Text>
          ) : null;
        })()}
        {state ? (
          <Text
            variant="caption"
            color={mine ? colors.onPrimary : colors.textSubtle}
            style={{ alignSelf: 'flex-end', fontSize: 11 }}
          >
            {t(/** @type {import('@vouch/i18n').MessageKey} */ (STATE.get(state)))}
          </Text>
        ) : null}
        {item.type === 'outgoing' && item.outgoing.state === 'failed' ? (
          <Button
            variant="ghost"
            title={t('chat.retry')}
            onPress={() => retry(item.outgoing.clientMsgId)}
          />
        ) : null}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Slot
        name="chat.intro"
        render={(item) => <item.component conversationId={conversationId} user={peer} />}
      />
      <FlatList
        inverted
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderItem}
        contentContainerStyle={{ padding: space[3] }}
        onEndReached={() => void chat.loadOlder()}
        onEndReachedThreshold={0.3}
        initialNumToRender={20}
        windowSize={11}
        accessibilityLabel={t('chat.messages', { name: '' })}
      />
      {ended ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: space[2],
            margin: space[3],
            padding: space[3],
            borderRadius: radius.card,
            backgroundColor: colors.warningSoft,
          }}
        >
          <Icon icon={Lock} size={20} color={colors.warningText} />
          <Text variant="label" color={colors.warningText} style={{ flexShrink: 1 }}>
            {t(ended === 'deleted' ? 'chat.closed.deleted' : 'chat.closed.unmatched')}
          </Text>
        </View>
      ) : (
        <>
          <Slot
            name="chat.gameBar"
            render={(item) => <item.component conversationId={conversationId} user={peer} />}
          />
          <Slot
            name="chat.starters"
            render={(item) => (
              <item.component
                user={peer}
                conversationId={conversationId}
                empty={rows.length === 0}
                onSend={send}
              />
            )}
          />
          <Composer onSend={send} />
        </>
      )}
    </KeyboardAvoidingView>
  );
}
