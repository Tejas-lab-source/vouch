// @ts-check
import { freeNowStarterKeys, useFreeNowEnabled, useFreeNowIntro } from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';

/**
 * Phase 34: a chat that started with two waves opens with "You both waved" and three ready lines
 * for the activity (`chat.starters`). Tapping one sends it as a normal message (every chat check
 * applies); typing is always allowed. Shown only while the chat has no messages.
 * @param {{ conversationId: string, empty: boolean, onSend: (text: string) => void }} props
 */
export function FreeNowStarters({ conversationId, empty, onSend }) {
  const enabled = useFreeNowEnabled();
  const intro = useFreeNowIntro(conversationId, { enabled: enabled && empty });
  if (!enabled || !empty || !intro.data) return null;
  return (
    <section
      className="w-free__starters"
      aria-label={t('freeNow.chat.bothWaved')}
      data-testid="free-now-starters"
    >
      <p className="w-free__subtitle">{t('freeNow.chat.bothWaved')}</p>
      <p className="w-muted">{t('freeNow.chat.pick')}</p>
      <ul className="w-free__starter-list">
        {freeNowStarterKeys(intro.data).map((key) => (
          <li key={key}>
            <button type="button" className="w-free__starter" onClick={() => onSend(tx(key))}>
              {tx(key)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
