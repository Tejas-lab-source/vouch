// @ts-check
/* eslint-disable security/detect-object-injection -- fixed small arrays and a typed error map */
import {
  GAME_KEY,
  GAME_ORDER,
  gameControls,
  gameErrorKind,
  useConversationGame,
  useGameActions,
  useGameCatalog,
  useGamesEnabled,
  useGameTip,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

/** @typedef {import('@vouch/i18n').MessageKey} MessageKey */
/** @type {Record<'rate' | 'closed' | 'unavailable' | 'error', MessageKey>} */
const ERRORS = {
  rate: 'games.error.rate',
  closed: 'games.error.closed',
  unavailable: 'games.error.unavailable',
  error: 'games.error.generic',
};
/** @param {string} id */
const key = (id) => new Map(Object.entries(GAME_KEY)).get(id) ?? 'wouldYouRather';

/** The picker: nine games, mood, deck, language. @param {{ conversationId: string, open: boolean, onClose: () => void }} props */
function Picker({ conversationId, open, onClose }) {
  const { colors, space } = useTheme();
  const catalog = useGameCatalog(conversationId, { enabled: open });
  const { invite } = useGameActions(conversationId);
  const [game, setGame] = useState(/** @type {string | null} */ (null));
  const [intensity, setIntensity] = useState(/** @type {'chill' | 'flirty'} */ ('chill'));
  const [deck, setDeck] = useState(/** @type {'general' | 'campus'} */ ('general'));
  const [lang, setLang] = useState(/** @type {'en' | 'hi' | 'hinglish'} */ ('en'));
  const info = /** @type {any} */ (catalog.data);
  /** @param {string} legend @param {readonly string[]} values @param {string} current @param {(v: any) => void} set @param {(v: string) => string} label */
  const choice = (legend, values, current, set, label) => (
    <View accessibilityLabel={legend} style={{ gap: space[1] }}>
      <Text variant="label">{legend}</Text>
      <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
        {values.map((v) => (
          <Button
            key={v}
            compact
            variant={current === v ? 'primary' : 'secondary'}
            title={label(v)}
            onPress={() => set(v)}
          />
        ))}
      </View>
    </View>
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('games.picker.title')}>
      <Text color={colors.textMuted}>{t('games.picker.intro')}</Text>
      <View style={{ gap: space[2], marginVertical: space[3] }}>
        {GAME_ORDER.filter(
          (id) => !info || info.games.some((/** @type {{ id: string }} */ g) => g.id === id),
        ).map((id) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={t(/** @type {MessageKey} */ (`games.name.${key(id)}`))}
            accessibilityState={{ checked: game === id }}
            onPress={() => setGame(id)}
            style={{
              padding: space[3],
              borderRadius: 12,
              borderWidth: 1,
              borderColor: game === id ? colors.primary : colors.border,
            }}
          >
            <Text variant="label">{t(/** @type {MessageKey} */ (`games.name.${key(id)}`))}</Text>
            <Text color={colors.textMuted}>
              {t(/** @type {MessageKey} */ (`games.desc.${key(id)}`))}
            </Text>
          </Pressable>
        ))}
      </View>
      {info ? (
        <View style={{ gap: space[3] }}>
          {choice(t('games.intensity.label'), info.intensities, intensity, setIntensity, (v) =>
            t(/** @type {MessageKey} */ (`games.intensity.${v}`)),
          )}
          {choice(t('games.deck.label'), info.decks, deck, setDeck, (v) =>
            t(/** @type {MessageKey} */ (`games.deck.${v}`)),
          )}
          {choice(t('games.lang.label'), info.languages, lang, setLang, (v) =>
            t(/** @type {MessageKey} */ (`games.lang.${v}`)),
          )}
          <Text color={colors.textMuted}>
            {t('games.invite.left', { n: info.invitesLeftToday })}
          </Text>
        </View>
      ) : null}
      {invite.isError ? (
        <Text color={colors.danger}>{t(ERRORS[gameErrorKind(invite.error)])}</Text>
      ) : null}
      <Button
        title={t('games.invite.send')}
        loading={invite.isPending}
        disabled={!game || (info?.invitesLeftToday ?? 1) < 1}
        onPress={() =>
          game && invite.mutate({ game, intensity, deck, lang }, { onSuccess: onClose })
        }
      />
    </Sheet>
  );
}

/**
 * Above the composer: "Play a game" while no game is open, or the invite, the prompt with its one
 * input, and Skip and End (always shown while a game is open). Not shown while `chat.games.v1` is
 * off or the chat is closed.
 * @param {{ conversationId: string, closed?: boolean }} props
 */
export function GameBar({ conversationId, closed = false }) {
  const { colors, space, radius, font } = useTheme();
  const enabled = useGamesEnabled();
  const query = useConversationGame(conversationId, { enabled: enabled && !closed });
  const actions = useGameActions(conversationId);
  const { tip, dismiss } = useGameTip(conversationId);
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState('');
  const [extra, setExtra] = useState('');
  const [statements, setStatements] = useState(['', '', '']);
  const [lie, setLie] = useState(0);
  if (!enabled || closed) return null;
  const view = query.data ?? null;
  const controls = gameControls(view);
  const frame = {
    gap: space[2],
    padding: space[3],
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  };
  if (controls.mode === 'none' || !view) {
    return (
      <View style={frame}>
        <Button
          compact
          variant="ghost"
          title={t('games.open')}
          testID="game-open"
          onPress={() => setPicking(true)}
        />
        <Picker conversationId={conversationId} open={picking} onClose={() => setPicking(false)} />
      </View>
    );
  }
  const busy = Object.values(actions).some((m) => m.isPending);
  const failed = Object.values(actions).find((m) => m.isError);
  const act = (/** @type {Parameters<typeof actions.act.mutate>[0]} */ body) =>
    actions.act.mutate(body, {
      onSuccess: () => {
        setText('');
        setExtra('');
        setStatements(['', '', '']);
      },
    });
  const prompt = /** @type {{ t?: string, text?: string, o?: unknown[] } | null} */ (view.prompt);
  const questions = /** @type {{ t?: string, text?: string, o?: unknown[] }[] | undefined} */ (
    view.questions
  );
  const current =
    view.game === 'compat_quiz' ? questions?.[view.progress?.[view.youAre] ?? 0] : prompt;
  /** @param {string} label @param {string} value @param {(v: string) => void} set @param {number} max */
  const input = (label, value, set, max = 200) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={colors.textMuted}
      value={value}
      maxLength={max}
      onChangeText={set}
      style={{
        ...font('body'),
        minHeight: 44,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.button,
        paddingHorizontal: space[3],
        color: colors.text,
        backgroundColor: 'rgba(26, 15, 53, 0.9)',
      }}
    />
  );
  const send = (/** @type {'answer' | 'set' | 'ask' | 'guess'} */ type) => (
    <>
      {input(t('games.answer.placeholder'), text, setText)}
      <Button
        title={t('games.answer.send')}
        disabled={busy || !text.trim()}
        onPress={() => act({ type, text: text.trim() })}
      />
    </>
  );
  /** @param {number} n @param {unknown[] | undefined} labels */
  const picks = (n, labels) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {Array.from({ length: n }, (_, i) => (
        <Button
          key={i}
          variant="secondary"
          disabled={busy}
          title={typeof labels?.[i] === 'string' ? labels[i] : t('games.option', { n: i + 1 })}
          onPress={() => act({ type: 'answer', value: i })}
        />
      ))}
    </View>
  );
  const name = t(/** @type {MessageKey} */ (`games.name.${key(view.game)}`));
  return (
    <View style={frame} accessibilityLabel={name} testID="game-bar">
      <View style={{ flexDirection: 'row', gap: space[3], flexWrap: 'wrap' }}>
        <Text variant="label">{name}</Text>
        {view.rounds > 0 ? (
          <Text color={colors.textMuted}>
            {t('games.progress', { r: Math.min(view.round + 1, view.rounds), n: view.rounds })}
          </Text>
        ) : null}
        <Text color={colors.textMuted}>
          {controls.mode === 'play' ? t('games.yourTurn') : ''}
          {controls.mode === 'wait' ? t('games.theirTurn') : ''}
        </Text>
      </View>
      {tip ? (
        <View accessibilityRole="alert" style={{ gap: space[1] }}>
          <Text color={colors.warningText}>{t('games.pressure.tip')}</Text>
          <Button compact variant="ghost" title={t('games.tip.dismiss')} onPress={dismiss} />
        </View>
      ) : null}
      {controls.mode === 'invitee' ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button
            title={t('games.accept')}
            loading={actions.accept.isPending}
            onPress={() => actions.accept.mutate()}
          />
          <Button
            variant="ghost"
            title={t('games.decline')}
            loading={actions.decline.isPending}
            onPress={() => actions.decline.mutate()}
          />
        </View>
      ) : null}
      {controls.mode === 'inviter' ? (
        <Text color={colors.textMuted}>{t('games.invite.waiting')}</Text>
      ) : null}
      {controls.mode === 'play' && current && controls.input !== 'truth_dare' ? (
        <Text variant="label">{current.t ?? current.text ?? ''}</Text>
      ) : null}
      {controls.mode === 'play' && view.game === 'truth_or_dare' ? (
        <Text color={colors.textMuted}>{t('games.dare.rules')}</Text>
      ) : null}
      {controls.input === 'choice'
        ? picks(
            controls.options,
            view.game === 'never_have_i_ever' ? [t('games.yes'), t('games.no')] : current?.o,
          )
        : null}
      {controls.input === 'truth_dare' ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button
            title={t('games.truth')}
            disabled={busy}
            onPress={() => act({ type: 'choose', value: 'truth' })}
          />
          <Button
            title={t('games.dare')}
            disabled={busy}
            onPress={() => act({ type: 'choose', value: 'dare' })}
          />
        </View>
      ) : null}
      {controls.input === 'answer' ? send('answer') : null}
      {controls.input === 'secret' ? (
        <>
          <Text color={colors.textMuted}>{t('games.twenty.secret')}</Text>
          {send('set')}
        </>
      ) : null}
      {controls.input === 'ask' ? (
        <>
          <Text color={colors.textMuted}>{t('games.ask')}</Text>
          {send('ask')}
          <Button
            variant="ghost"
            title={t('games.guess')}
            disabled={busy || !text.trim()}
            onPress={() => act({ type: 'guess', text: text.trim() })}
          />
        </>
      ) : null}
      {controls.input === 'guess' ? (
        <>
          {view.clue ? <Text>{view.clue}</Text> : null}
          {send('guess')}
        </>
      ) : null}
      {controls.input === 'yes_no' ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button
            title={t('games.yes')}
            disabled={busy}
            onPress={() => act({ type: 'answer', value: 0 })}
          />
          <Button
            title={t('games.no')}
            disabled={busy}
            onPress={() => act({ type: 'answer', value: 1 })}
          />
        </View>
      ) : null}
      {controls.input === 'lie' ? (
        <>
          <Text>{t('games.lie.pick')}</Text>
          {picks(3, view.statements ?? [])}
        </>
      ) : null}
      {controls.input === 'clue' ? (
        <>
          {input(t('games.emoji.clue'), text, setText, 80)}
          {input(t('games.emoji.answer'), extra, setExtra)}
          <Button
            title={t('games.answer.send')}
            disabled={busy || !text.trim() || !extra.trim()}
            onPress={() => act({ type: 'set', clue: text.trim(), text: extra.trim() })}
          />
        </>
      ) : null}
      {controls.input === 'statements' ? (
        <>
          <Text color={colors.textMuted}>{t('games.statements.hint')}</Text>
          {statements.map((s, i) => (
            <View key={i} style={{ gap: space[1] }}>
              {input(
                t('games.statements.label', { n: i + 1 }),
                s,
                (v) => setStatements(statements.map((x, j) => (j === i ? v : x))),
                120,
              )}
              <Button
                compact
                variant={lie === i ? 'primary' : 'ghost'}
                title={t('games.statements.lie')}
                onPress={() => setLie(i)}
              />
            </View>
          ))}
          <Button
            title={t('games.answer.send')}
            disabled={busy || !statements.every((s) => s.trim())}
            onPress={() => act({ type: 'set', texts: statements.map((s) => s.trim()), value: lie })}
          />
        </>
      ) : null}
      {failed ? (
        <Text accessibilityRole="alert" color={colors.textMuted}>
          {t(ERRORS[gameErrorKind(failed.error)])}
        </Text>
      ) : null}
      {controls.canSkip || controls.canEnd ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {controls.canSkip ? (
            <Button
              compact
              variant="ghost"
              title={t('games.skip')}
              disabled={busy}
              onPress={() => actions.skip.mutate()}
            />
          ) : null}
          {controls.canEnd ? (
            <Button
              compact
              variant="ghost"
              title={t('games.end')}
              disabled={busy}
              onPress={() => actions.end.mutate()}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
