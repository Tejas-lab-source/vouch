// @ts-check
import { VICTIM_HELP } from '@vouch/domain';
import { conversationAsText, useConversationExport } from '@vouch/features-core';
import { createTranslator } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';

/**
 * Victim help (Phase 15A, owner clarification 3): what to do when someone threatens to share
 * photos or asks for money. English and Hindi (Hindi marked for review). With `?c=<id>` it
 * also downloads that conversation as evidence (the student's own copy, never uploaded).
 */
export function VictimHelpPage() {
  const [params] = useSearchParams();
  const conversationId = params.get('c');
  const [locale, setLocale] = useState(/** @type {'en' | 'hi'} */ ('en'));
  const t = createTranslator(locale);
  const download = useConversationExport();
  const [saved, setSaved] = useState(false);

  const save = async () => {
    if (!conversationId) return;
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
    <main className="w-page w-notice" lang={locale}>
      <p>
        <Button variant="ghost" onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}>
          {locale === 'en' ? t('help.hindi') : t('help.english')}
        </Button>
      </p>
      <h1 className="w-title">{t('help.title')}</h1>
      <p>{t('help.intro')}</p>
      <ol className="w-help-list">
        <li>{t('help.dontPay')}</li>
        <li>{t('help.dontDelete')}</li>
        <li>{t('help.screenshots')}</li>
        <li>{t('help.blockReport')}</li>
        <li>
          <a href={`tel:${VICTIM_HELP.helpline}`}>
            {t('help.call', { helpline: VICTIM_HELP.helpline })}
          </a>
        </li>
        <li>
          <a href={VICTIM_HELP.portal} target="_blank" rel="noreferrer noopener">
            {t('help.portal', { portal: 'cybercrime.gov.in' })}
          </a>
        </li>
      </ol>
      {conversationId ? (
        <div>
          <Button loading={download.isPending} onClick={() => void save()}>
            {t('help.download')}
          </Button>
          {saved ? <p role="status">{t('help.downloaded')}</p> : null}
          {download.isError ? <p role="alert">{t('common.error')}</p> : null}
        </div>
      ) : null}
      <p>
        <Link to="/grievance">{t('grievance.title')}</Link>
      </p>
      <p>
        <Link to="/settings/safety">{t('settings.safety.title')}</Link>
      </p>
    </main>
  );
}
