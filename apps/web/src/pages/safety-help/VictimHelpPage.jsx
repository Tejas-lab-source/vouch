// @ts-check
import { VICTIM_HELP } from '@vouch/domain';
import { useConfig, useConversations, useSession } from '@vouch/features-core';
import { createTranslator } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DownloadChat } from '../../entities/conversation-export/DownloadChat.jsx';

/**
 * Victim help (Phase 15A, owner clarification 3): what to do when someone threatens to share
 * photos or asks for money. English and Hindi (Hindi marked for review).
 *
 * Evidence is saved with "Download this chat" (the student's own copy, never uploaded), not
 * screenshots (owner, decision 30). With `?c=<id>` the page offers that conversation; signed
 * in without one, it lists the student's chats to choose from.
 */
export function VictimHelpPage() {
  const [params] = useSearchParams();
  const conversationId = params.get('c');
  const [locale, setLocale] = useState(/** @type {'en' | 'hi'} */ ('en'));
  const t = createTranslator(locale);
  const { signedIn } = useSession();
  const supportEmail = useConfig().data?.supportEmail;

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
        <li>{t('help.saveEvidence')}</li>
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
        <DownloadChat conversationId={conversationId} t={t} variant="primary" />
      ) : signedIn ? (
        <ChatPicker t={t} />
      ) : null}
      {supportEmail ? (
        <p>
          <a href={`mailto:${supportEmail}`}>{t('help.emailSupport', { email: supportEmail })}</a>
        </p>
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

/**
 * Every chat of the signed-in student, each with its own download (no report needed).
 * @param {{ t: (key: any, params?: any) => string }} props
 */
function ChatPicker({ t }) {
  const { conversations } = useConversations();
  if (conversations.length === 0) return null;
  return (
    <section aria-labelledby="help-choose-chat">
      <p id="help-choose-chat">{t('help.chooseChat')}</p>
      <ul className="w-help-list">
        {conversations.map((c) => (
          <li key={c.conversationId}>
            <DownloadChat
              conversationId={c.conversationId}
              label={t('help.downloadWith', { name: c.user.name })}
              t={t}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
