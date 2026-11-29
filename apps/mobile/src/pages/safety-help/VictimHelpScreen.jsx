// @ts-check
import { VICTIM_HELP } from '@vouch/domain';
import { conversationAsText, useConversationExport } from '@vouch/features-core';
import { createTranslator } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Linking, ScrollView, Share } from 'react-native';

/**
 * Victim help (Phase 15A, owner clarification 3): what to do when someone threatens to share
 * photos or asks for money. English and Hindi (Hindi marked for review). With a conversation,
 * the chat can be shared out of the app as text evidence (the student's own copy).
 * @param {{ conversationId?: string | null }} props
 */
export function VictimHelpScreen({ conversationId = null }) {
  const { colors, space } = useTheme();
  const [locale, setLocale] = useState(/** @type {'en' | 'hi'} */ ('en'));
  const t = createTranslator(locale);
  const download = useConversationExport();
  const [saved, setSaved] = useState(false);
  const body = { marginBottom: space[3] };

  const save = async () => {
    if (!conversationId) return;
    const exported = await download.mutateAsync(conversationId);
    await Share.share({ message: conversationAsText(exported, { me: 'Me', them: 'Them' }) });
    setSaved(true);
  };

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
      {['help.dontPay', 'help.dontDelete', 'help.screenshots', 'help.blockReport'].map((key, i) => (
        <Text key={key} style={body}>
          {i + 1}. {t(/** @type {any} */ (key))}
        </Text>
      ))}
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
        <>
          <Button
            variant="secondary"
            title={t('help.download')}
            loading={download.isPending}
            onPress={() => void save()}
          />
          {saved ? <Text accessibilityLiveRegion="polite">{t('help.downloaded')}</Text> : null}
        </>
      ) : null}
    </ScrollView>
  );
}
