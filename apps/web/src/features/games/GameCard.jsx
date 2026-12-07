// @ts-check
import { GAME_KEY, parseGameCard, useConversationGame } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/** @param {string} game */
const gameName = (game) =>
  t(`games.name.${new Map(Object.entries(GAME_KEY)).get(game) ?? 'wouldYouRather'}`);

/** @param {unknown} n */
const num = (n) => (typeof n === 'number' ? n : 0);

/**
 * The renderer of a `game` message (registered in `chat.messageRenderers`). One neutral card per
 * event: the invite, a prompt, a reveal, a summary. A card never says someone lost, never shows
 * a streak, and "Maybe later" is all the other person sees of a decline. Every card has a Report
 * button (the chat's report flow, with this card among the evidence).
 * @param {{ message: { conversationId: string, body: string, seq: number }, onReport?: (seq: number) => void }} props
 */
export function GameCard({ message, onReport }) {
  const card = parseGameCard(message.body);
  const game = useConversationGame(message.conversationId, { enabled: card !== null });
  if (!card) return null;
  const me = game.data?.youAre;
  /** @param {unknown} slot */
  const who = (slot) => (slot === me ? t('games.who.you') : t('games.who.them'));
  const kind = String(card.c);
  const gameLabel = game.data ? gameName(game.data.game) : t('games.title');
  /** @type {import('react').ReactNode} */
  let body = null;
  switch (kind) {
    case 'invite':
      body = t('games.invite.received', { game: gameLabel });
      break;
    case 'later':
      body = t('games.card.later');
      break;
    case 'start':
      body = t('games.card.start', { game: gameLabel, n: num(card.n) });
      break;
    case 'turn':
      body = t('games.card.turn', { who: who(card.u) });
      break;
    case 'skip':
      body = t('games.card.skip');
      break;
    case 'end':
      body = t('games.card.end');
      break;
    case 'nudge':
      body = t('games.card.nudge');
      break;
    case 'prompt':
      body = (
        <>
          <strong>{String(card.t ?? '')}</strong>
          {Array.isArray(card.o) ? (
            <ol className="w-game__options">
              {card.o.map((o, i) => (
                <li key={`${i}:${String(o)}`}>{String(o)}</li>
              ))}
            </ol>
          ) : null}
        </>
      );
      break;
    case 'answer':
      body =
        typeof card.t === 'string' ? (
          <>
            <span className="w-game__who">{who(card.u)}</span> {card.t}
          </>
        ) : (
          t('games.card.skip')
        );
      break;
    case 'reveal':
      body = Array.isArray(card.p)
        ? card.same
          ? t('games.reveal.same')
          : t('games.reveal.diff')
        : typeof card.of === 'number'
          ? t('games.reveal.quiz', { n: num(card.n), of: num(card.of) })
          : card.a !== undefined
            ? String(card.a)
            : card.ok
              ? t('games.card.guess.ok')
              : t('games.card.guess.no');
      break;
    case 'summary':
      body = t('games.summary', { n: num(card.n), of: num(card.of) });
      break;
    case 'statements':
      body = (
        <ol className="w-game__options">
          {(Array.isArray(card.st) ? card.st : []).map((s, i) => (
            <li key={`${i}:${String(s)}`}>{String(s)}</li>
          ))}
        </ol>
      );
      break;
    case 'clue':
      body = <span className="w-game__emoji">{String(card.e ?? '')}</span>;
      break;
    case 'guess':
      body = (
        <>
          {typeof card.t === 'string' ? card.t : ''}{' '}
          {card.ok ? t('games.card.guess.ok') : t('games.card.guess.no')}
        </>
      );
      break;
    case 'question':
      body = String(card.t ?? '');
      break;
    case 'ready':
      body = t('games.card.start', { game: gameLabel, n: 20 });
      break;
    default:
      return null;
  }
  return (
    <div className="w-game" role="group" aria-label={t('games.cardLabel')}>
      <p className="w-game__body">{body}</p>
      {onReport ? (
        <button
          type="button"
          className="v-button v-button--ghost w-game__report"
          onClick={() => onReport(message.seq)}
        >
          {t('games.report')}
        </button>
      ) : null}
    </div>
  );
}
