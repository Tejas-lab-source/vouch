// @ts-check
import { conversationAsText, useConversationExport } from '@vouch/features-core';
import { t as english } from '@vouch/i18n';
import { Button, Download, IconButton, Text } from '@vouch/ui-native';
import { useState } from 'react';
import { Share } from 'react-native';

/**
 * "Download this chat" (Phase 15A, victim help): the member's own copy of a conversation as
 * text, shared out of the app (save to Files, send to themselves). This is the evidence route
 * that replaces screenshots (blocked by FLAG_SECURE on Android, warned on iOS). Offered in the
 * chat menu (before any report), in the report sheet and on the victim help screen.
 * `compact` is the icon button of the chat header (named "Download this chat"); the share
 * sheet that opens is its feedback.
 * @param {{ conversationId: string, label?: string, t?: (key: any, params?: any) => string, variant?: 'primary' | 'secondary' | 'ghost', compact?: boolean }} props
 */
export function DownloadChat({
  conversationId,
  label,
  t = english,
  variant = 'secondary',
  compact = false,
}) {
  const download = useConversationExport();
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const exported = await download.mutateAsync(conversationId);
    await Share.share({ message: conversationAsText(exported, { me: 'Me', them: 'Them' }) });
    setSaved(true);
  };
  if (compact) {
    return (
      <IconButton icon={Download} label={label ?? t('help.download')} onPress={() => void save()} />
    );
  }
  return (
    <>
      <Button
        variant={variant}
        title={label ?? t('help.download')}
        loading={download.isPending}
        onPress={() => void save()}
      />
      {saved ? <Text accessibilityLiveRegion="polite">{t('help.downloaded')}</Text> : null}
      {download.isError ? <Text accessibilityLiveRegion="polite">{t('common.error')}</Text> : null}
    </>
  );
}
