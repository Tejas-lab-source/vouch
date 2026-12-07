// @ts-check
/* eslint-disable security/detect-object-injection -- fixed small arrays and a typed error map */
import {
  GAME_KEY,
  gameControls,
  gameErrorKind,
  useConversationGame,
  useGameActions,
  useGamesEnabled,
  useGameTip,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useId, useState } from 'react';

/** @type {Record<'rate' | 'closed' | 'unavailable' | 'error', import('@vouch/i18n').MessageKey>} */
const ERRORS = {
  rate: 'games.error.rate',
  closed: 'games.error.closed',
  unavailable: 'games.error.unavailable',
  error: 'games.error.generic',
};

/** @param {{ options: number, labels?: unknown[], onPick: (i: number) => void, disabled: boolean }} props */
function Choices({ options, labels = [], onPick, disabled }) {
  return (
    <div className="w-game__choices" role="group">
      {Array.from({ length: options }, (_, i) => (
        <Button key={i} variant="secondary" disabled={disabled} onClick={() => onPick(i)}>
          {typeof labels[i] === 'string' ? labels[i] : t('games.option', { n: i + 1 })}
        </Button>
      ))}
    </div>
  );
}

/**
 * The controls of the game in this chat, above the composer (`chat.gameBar`): the invite (accept or
 * "Maybe later"), the prompt and its one input, and Skip and End, which are always shown while a
 * game is open. Not shown while `chat.games.v1` is off or the chat is closed.
 * @param {{ conversationId: string, closed?: boolean }} props
 */
export function GameBar({ conversationId, closed = false }) {
  const enabled = useGamesEnabled();
  const query = useConversationGame(conversationId, { enabled: enabled && !closed });
  const actions = useGameActions(conversationId);
  const { tip, dismiss } = useGameTip(conversationId);
  const [text, setText] = useState('');
  const [extra, setExtra] = useState('');
  const [statements, setStatements] = useState(['', '', '']);
  const [lie, setLie] = useState(0);
  const field = useId();
  const view = query.data ?? null;
  const controls = gameControls(view);
  if (!enabled || closed || controls.mode === 'none' || !view) return null;
  const busy = Object.values(actions).some((m) => m.isPending);
  const failed = Object.values(actions).find((m) => m.isError);
  const label = t(
    `games.name.${new Map(Object.entries(GAME_KEY)).get(view.game) ?? 'wouldYouRather'}`,
  );
  const act = (/** @type {Parameters<typeof actions.act.mutate>[0]} */ body) => {
    actions.act.mutate(body, {
      onSuccess: () => {
        setText('');
        setExtra('');
        setStatements(['', '', '']);
      },
    });
  };
  const prompt = /** @type {{ t?: string, text?: string, o?: unknown[] } | null} */ (view.prompt);
  const questions = /** @type {{ t?: string, text?: string, o?: unknown[] }[] | undefined} */ (
    view.questions
  );
  const quizAt = view.progress?.[view.youAre] ?? 0;
  const current = view.game === 'compat_quiz' ? questions?.[quizAt] : prompt;
  const submitText = (/** @type {'answer' | 'set' | 'ask' | 'guess'} */ type) => (
    <form
      className="w-game__form"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) act({ type, text: text.trim() });
      }}
    >
      <label className="v-visually-hidden" htmlFor={field}>
        {t('games.answer.placeholder')}
      </label>
      <input
        id={field}
        className="v-input"
        value={text}
        maxLength={200}
        placeholder={t('games.answer.placeholder')}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" disabled={busy || !text.trim()}>
        {t('games.answer.send')}
      </Button>
    </form>
  );
  return (
    <section className="w-game-bar" aria-label={label} data-testid="game-bar">
      <header className="w-game-bar__head">
        <strong>{label}</strong>
        {view.rounds > 0 ? (
          <span className="w-muted">
            {t('games.progress', { r: Math.min(view.round + 1, view.rounds), n: view.rounds })}
          </span>
        ) : null}
        <span className="w-muted">
          {controls.mode === 'play' ? t('games.yourTurn') : null}
          {controls.mode === 'wait' ? t('games.theirTurn') : null}
        </span>
      </header>
      {tip ? (
        <p role="note" className="w-game-bar__tip">
          {t('games.pressure.tip')}{' '}
          <Button variant="ghost" onClick={dismiss}>
            {t('games.tip.dismiss')}
          </Button>
        </p>
      ) : null}
      {controls.mode === 'invitee' ? (
        <div className="w-game__choices">
          <Button loading={actions.accept.isPending} onClick={() => actions.accept.mutate()}>
            {t('games.accept')}
          </Button>
          <Button
            variant="ghost"
            loading={actions.decline.isPending}
            onClick={() => actions.decline.mutate()}
          >
            {t('games.decline')}
          </Button>
        </div>
      ) : null}
      {controls.mode === 'inviter' ? <p className="w-muted">{t('games.invite.waiting')}</p> : null}
      {controls.mode === 'play' && current && controls.input !== 'truth_dare' ? (
        <p className="w-game__prompt">{current.t ?? current.text ?? ''}</p>
      ) : null}
      {controls.mode === 'play' && view.game === 'truth_or_dare' ? (
        <p className="w-muted">{t('games.dare.rules')}</p>
      ) : null}
      {controls.input === 'choice' ? (
        <Choices
          options={controls.options}
          labels={view.game === 'never_have_i_ever' ? [t('games.yes'), t('games.no')] : current?.o}
          disabled={busy}
          onPick={(value) => act({ type: 'answer', value })}
        />
      ) : null}
      {controls.input === 'truth_dare' ? (
        <div className="w-game__choices">
          <Button disabled={busy} onClick={() => act({ type: 'choose', value: 'truth' })}>
            {t('games.truth')}
          </Button>
          <Button disabled={busy} onClick={() => act({ type: 'choose', value: 'dare' })}>
            {t('games.dare')}
          </Button>
        </div>
      ) : null}
      {controls.input === 'answer' ? submitText('answer') : null}
      {controls.input === 'secret' ? (
        <>
          <p className="w-muted">{t('games.twenty.secret')}</p>
          {submitText('set')}
        </>
      ) : null}
      {controls.input === 'ask' ? (
        <>
          <p className="w-muted">{t('games.ask')}</p>
          {submitText('ask')}
          <Button
            variant="ghost"
            disabled={busy || !text.trim()}
            onClick={() => act({ type: 'guess', text: text.trim() })}
          >
            {t('games.guess')}
          </Button>
        </>
      ) : null}
      {controls.input === 'guess' ? (
        <>
          {view.clue ? <p className="w-game__emoji">{view.clue}</p> : null}
          {submitText('guess')}
        </>
      ) : null}
      {controls.input === 'yes_no' ? (
        <>
          {typeof prompt?.t === 'string' ? <p>{prompt.t}</p> : null}
          <div className="w-game__choices">
            <Button disabled={busy} onClick={() => act({ type: 'answer', value: 0 })}>
              {t('games.yes')}
            </Button>
            <Button disabled={busy} onClick={() => act({ type: 'answer', value: 1 })}>
              {t('games.no')}
            </Button>
          </div>
        </>
      ) : null}
      {controls.input === 'lie' ? (
        <>
          <p>{t('games.lie.pick')}</p>
          <Choices
            options={3}
            labels={view.statements ?? []}
            disabled={busy}
            onPick={(value) => act({ type: 'answer', value })}
          />
        </>
      ) : null}
      {controls.input === 'clue' ? (
        <form
          className="w-game__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim() && extra.trim())
              act({ type: 'set', clue: text.trim(), text: extra.trim() });
          }}
        >
          <input
            className="v-input"
            aria-label={t('games.emoji.clue')}
            placeholder={t('games.emoji.clue')}
            value={text}
            maxLength={80}
            onChange={(event) => setText(event.target.value)}
          />
          <input
            className="v-input"
            aria-label={t('games.emoji.answer')}
            placeholder={t('games.emoji.answer')}
            value={extra}
            maxLength={200}
            onChange={(event) => setExtra(event.target.value)}
          />
          <Button type="submit" disabled={busy || !text.trim() || !extra.trim()}>
            {t('games.answer.send')}
          </Button>
        </form>
      ) : null}
      {controls.input === 'statements' ? (
        <form
          className="w-game__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (statements.every((s) => s.trim()))
              act({ type: 'set', texts: statements.map((s) => s.trim()), value: lie });
          }}
        >
          <p className="w-muted">{t('games.statements.hint')}</p>
          {statements.map((s, i) => (
            <div key={i} className="w-game__statement">
              <input
                className="v-input"
                aria-label={t('games.statements.label', { n: i + 1 })}
                value={s}
                maxLength={120}
                onChange={(event) =>
                  setStatements(statements.map((x, j) => (j === i ? event.target.value : x)))
                }
              />
              <label>
                <input type="radio" name="lie" checked={lie === i} onChange={() => setLie(i)} />{' '}
                {t('games.statements.lie')}
              </label>
            </div>
          ))}
          <Button type="submit" disabled={busy || !statements.every((s) => s.trim())}>
            {t('games.answer.send')}
          </Button>
        </form>
      ) : null}
      {failed ? (
        <p role="alert" className="w-muted">
          {t(ERRORS[gameErrorKind(failed.error)])}
        </p>
      ) : null}
      {controls.canSkip || controls.canEnd ? (
        <div className="w-game__always">
          {controls.canSkip ? (
            <Button variant="ghost" disabled={busy} onClick={() => actions.skip.mutate()}>
              {t('games.skip')}
            </Button>
          ) : null}
          {controls.canEnd ? (
            <Button variant="ghost" disabled={busy} onClick={() => actions.end.mutate()}>
              {t('games.end')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
