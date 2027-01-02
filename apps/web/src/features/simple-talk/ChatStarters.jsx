// @ts-check
import { sharedThings, starterMessages, useMyProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/**
 * Phase 33 (Stage 5, `chat.starters.v1`): 3–4 tap-to-send first messages, shown while the chat
 * is empty. Tapping one sends it as a normal message (every chat check applies).
 * @param {{ user: import('@vouch/features-core').ProfileCard | null, empty: boolean, onSend: (body: string) => unknown }} props
 */
export function ChatStarters({ user, empty, onSend }) {
  const me = useMyProfile();
  if (!empty || !user) return null;
  const starters = starterMessages(sharedThings(me.data, user), user);
  return (
    <section className="w-starters" aria-labelledby="chat-starters">
      <h2 id="chat-starters" className="v-field__hint">
        {t('simple.starter.title')}
      </h2>
      <ul className="w-starters__list">
        {starters.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className="w-tapchip w-starters__item"
              aria-label={t('simple.starter.send', { text: s.text })}
              onClick={() => void onSend(s.text)}
            >
              {s.text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
