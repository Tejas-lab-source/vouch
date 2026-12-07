// @ts-check
import { GAME_KEY, parseGameCard, useConversationGame } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/** @param {string} game */
const gameName = (game) =>
  t(`games.name.${new Map(Object.entries(GAME_KEY)).get(game) ?? 'wouldYouRather'}`);
/** @param {unknown} n */
const num = (n) => (typeof n === 'number' ? n : 0);

/**
 * The renderer of a `game` message on mobile: the same neutral cards as the web. No card says
 * someone lost; a decline is only "Maybe later"; every card has Report.
 * @param {{ message: { conversationId: string, body: string, seq: number }, mine?: boolean, onReport?: (seq: number) => void }} props
 */
export function GameCard({ message, mine = false, onReport }) {
  const { colors, space } = useTheme();
  const card = parseGameCard(message.body);
  const game = useConversationGame(message.conversationId, { enabled: card !== null });
  if (!card) return null;
  const me = game.data?.youAre;
  /** @param {unknown} slot */
  const who = (slot) => (slot === me ? t('games.who.you') : t('games.who.them'));
  const label = game.data ? gameName(game.data.game) : t('games.title');
  const color = mine ? colors.onPrimary : colors.text;
  /** @type {string} */
  let body;
  switch (card.c) {
    case 'invite':
      body = t('games.invite.received', { game: label });
      break;
    case 'later':
      body = t('games.card.later');
      break;
    case 'start':
      body = t('games.card.start', { game: label, n: num(card.n) });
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
      body = [
        String(card.t ?? ''),
        ...(Array.isArray(card.o) ? card.o.map((o, i) => `${i + 1}. ${String(o)}`) : []),
      ].join('\n');
      break;
    case 'answer':
      body = typeof card.t === 'string' ? `${who(card.u)}: ${card.t}` : t('games.card.skip');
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
      body = (Array.isArray(card.st) ? card.st : [])
        .map((s, i) => `${i + 1}. ${String(s)}`)
        .join('\n');
      break;
    case 'clue':
      body = String(card.e ?? '');
      break;
    case 'guess':
      body =
        `${typeof card.t === 'string' ? card.t : ''} ${card.ok ? t('games.card.guess.ok') : t('games.card.guess.no')}`.trim();
      break;
    case 'question':
      body = String(card.t ?? '');
      break;
    case 'ready':
      body = t('games.card.start', { game: label, n: 20 });
      break;
    default:
      return null;
  }
  return (
    <View accessibilityLabel={t('games.cardLabel')} style={{ gap: space[2] }}>
      <Text color={color}>{body}</Text>
      {onReport ? (
        <Button
          compact
          variant="ghost"
          title={t('games.report')}
          onPress={() => onReport(message.seq)}
        />
      ) : null}
    </View>
  );
}
