// @ts-check
import {
  GAME_KEY,
  GAME_ORDER,
  gameErrorKind,
  useConversationGame,
  useGameActions,
  useGameCatalog,
  useGamesEnabled,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useState } from 'react';

/** @typedef {import('@vouch/i18n').MessageKey} MessageKey */

/**
 * "Play a game" in the composer (`chat.composerActions`), and the picker sheet: the nine games,
 * the mood (Chill by default; Flirty only when the server says both people allowed it), the deck
 * (Campus only for the same college) and the language. Hidden while a game is open or while
 * `chat.games.v1` is off.
 * @param {{ conversationId: string }} props
 */
export function GameButton({ conversationId }) {
  const enabled = useGamesEnabled();
  const current = useConversationGame(conversationId, { enabled });
  const [open, setOpen] = useState(false);
  const [game, setGame] = useState(/** @type {string | null} */ (null));
  const [intensity, setIntensity] = useState(/** @type {'chill' | 'flirty'} */ ('chill'));
  const [deck, setDeck] = useState(/** @type {'general' | 'campus'} */ ('general'));
  const [lang, setLang] = useState(/** @type {'en' | 'hi' | 'hinglish'} */ ('en'));
  const catalog = useGameCatalog(conversationId, { enabled: enabled && open });
  const { invite } = useGameActions(conversationId);
  if (!enabled) return null;
  const busyGame =
    current.data && !current.data.done && ['invited', 'active'].includes(current.data.status);
  const info = /** @type {any} */ (catalog.data);
  const key = (/** @type {string} */ id) =>
    new Map(Object.entries(GAME_KEY)).get(id) ?? 'wouldYouRather';
  return (
    <>
      <Button
        variant="ghost"
        type="button"
        disabled={Boolean(busyGame)}
        onClick={() => setOpen(true)}
        data-testid="game-open"
      >
        {t('games.open')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('games.picker.title')}>
        <p className="w-muted">{t('games.picker.intro')}</p>
        <ul className="w-game-picker" aria-label={t('games.title')}>
          {GAME_ORDER.filter(
            (id) => !info || info.games.some((/** @type {{ id: string }} */ g) => g.id === id),
          ).map((id) => (
            <li key={id}>
              <label className="w-game-picker__item">
                <input
                  type="radio"
                  name="game"
                  checked={game === id}
                  onChange={() => setGame(id)}
                />
                <span>
                  <strong>{t(`games.name.${key(id)}`)}</strong>
                  <span className="w-muted"> {t(`games.desc.${key(id)}`)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {info ? (
          <div className="w-game-picker__options">
            <fieldset>
              <legend>{t('games.intensity.label')}</legend>
              {info.intensities.map((/** @type {any} */ v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="intensity"
                    checked={intensity === v}
                    onChange={() => setIntensity(v)}
                  />{' '}
                  {t(/** @type {MessageKey} */ (`games.intensity.${v}`))}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('games.deck.label')}</legend>
              {info.decks.map((/** @type {any} */ v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="deck"
                    checked={deck === v}
                    onChange={() => setDeck(v)}
                  />{' '}
                  {t(/** @type {MessageKey} */ (`games.deck.${v}`))}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('games.lang.label')}</legend>
              {info.languages.map((/** @type {any} */ v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="lang"
                    checked={lang === v}
                    onChange={() => setLang(v)}
                  />{' '}
                  {t(/** @type {MessageKey} */ (`games.lang.${v}`))}
                </label>
              ))}
            </fieldset>
            <p className="w-muted">{t('games.invite.left', { n: info.invitesLeftToday })}</p>
          </div>
        ) : null}
        {invite.isError ? (
          <p role="alert">
            {t(`games.error.${gameErrorKind(invite.error) === 'rate' ? 'rate' : 'generic'}`)}
          </p>
        ) : null}
        <Button
          disabled={!game || (info?.invitesLeftToday ?? 1) < 1}
          loading={invite.isPending}
          onClick={() =>
            game &&
            invite.mutate({ game, intensity, deck, lang }, { onSuccess: () => setOpen(false) })
          }
        >
          {t('games.invite.send')}
        </Button>
      </Modal>
    </>
  );
}
