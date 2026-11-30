// @ts-check
import { conversationAsText, useConversationExport } from '@vouch/features-core';
import { t as english } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * "Download this chat" (Phase 15A, victim help): the member's own copy of a conversation as a
 * text file, saved on their device and never uploaded. This is the evidence route that
 * replaces screenshots (screenshots stay blocked or warned on chats). Offered in the chat
 * menu (before any report), in the report dialog and on the victim help page.
 * @param {{ conversationId: string, label?: string, t?: (key: any, params?: any) => string, variant?: 'primary' | 'secondary' | 'ghost' }} props
 */
export function DownloadChat({ conversationId, label, t = english, variant = 'secondary' }) {
  const download = useConversationExport();
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const exported = await download.mutateAsync(conversationId);
    const text = conversationAsText(exported, { me: 'Me', them: 'Them' });
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = globalThis.document.createElement('a');
    a.href = url;
    a.download = `vouch-chat-${exported.exportedAt.slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };
  return (
    <div>
      <Button variant={variant} loading={download.isPending} onClick={() => void save()}>
        {label ?? t('help.download')}
      </Button>
      {saved ? <p role="status">{t('help.downloaded')}</p> : null}
      {download.isError ? <p role="alert">{t('common.error')}</p> : null}
    </div>
  );
}
