// @ts-check
import { VICTIM_HELP } from '@vouch/domain';
import { useConversations, useSession } from '@vouch/features-core';
import { createTranslator } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { DownloadChat } from '../../entities/conversation-export/DownloadChat.jsx';

/**
 * Victim help (Phase 15A, owner clarification 3): what to do when someone threatens to share
 * photos or asks for money. English and Hindi (Hindi marked for review).
 *
 * Evidence is saved with "Download this chat" (the student's own copy), not screenshots
 * (owner, decision 30). With a conversation the screen offers it; signed in without one, it
 * lists the student's chats to choose from.
 * @param {{ conversationId?: string | null }} props
 */
export function VictimHelpScreen({ conversationId = null }) {
  const { colors, space } = useTheme();
  const [locale, setLocale] = useState(/** @type {'en' | 'hi'} */ ('en'));
  const t = createTranslator(locale);
  const { signedIn } = useSession();
  const body = { marginBottom: space[3] };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4] }}
    >
      <Button
        variant="ghost"
        compact
        title={locale === 'en' ? t('help.hindi') : t('help.english')}
        onPress={() => setLocale(locale === 'en' ? 'hi' : 'en')}
      />
      <Text variant="h2" accessibilityRole="header" style={body}>
        {t('help.title')}
      </Text>
      <Text style={body}>{t('help.intro')}</Text>
      {['help.dontPay', 'help.dontDelete', 'help.saveEvidence', 'help.blockReport'].map(
        (key, i) => (
          <Text key={key} style={body}>
            {i + 1}. {t(/** @type {any} */ (key))}
          </Text>
        ),
      )}
      <Button
        title={t('help.call', { helpline: VICTIM_HELP.helpline })}
        onPress={() => void Linking.openURL(`tel:${VICTIM_HELP.helpline}`)}
      />
      <Button
        variant="secondary"
        title={t('help.portal', { portal: 'cybercrime.gov.in' })}
        onPress={() => void Linking.openURL(VICTIM_HELP.portal)}
      />
      {conversationId ? (
        <DownloadChat conversationId={conversationId} t={t} variant="primary" />
      ) : signedIn ? (
        <ChatPicker t={t} />
      ) : null}
    </ScrollView>
  );
}

/**
 * Every chat of the signed-in student, each with its own download (no report needed).
 * @param {{ t: (key: any, params?: any) => string }} props
 */
function ChatPicker({ t }) {
  const { space } = useTheme();
  const { conversations } = useConversations();
  if (conversations.length === 0) return null;
  return (
    <>
      <Text variant="label" style={{ marginVertical: space[2] }}>
        {t('help.chooseChat')}
      </Text>
      {conversations.map((c) => (
        <DownloadChat
          key={c.conversationId}
          conversationId={c.conversationId}
          label={t('help.downloadWith', { name: c.user.name })}
          t={t}
        />
      ))}
    </>
  );
}
