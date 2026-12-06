// @ts-check
import {
  gossipErrorKind,
  useGossipComposer,
  useGossipHints,
  useGossipNicknames,
  useMyGossipPosts,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Toast } from '@vouch/ui-web';
import { useEffect, useId, useState } from 'react';
import { GossipResult } from './GossipResult.jsx';

const HINT_KEYS = /** @type {const} */ ({
  name: 'gossip.hint.name',
  phone: 'gossip.hint.phone',
  email: 'gossip.hint.email',
  handle: 'gossip.hint.handle',
  link: 'gossip.hint.link',
  roll: 'gossip.hint.roll',
  room: 'gossip.hint.room',
});

const ERROR_KEYS = new Map(
  /** @type {[string, string][]} */ ([
    ['tooNew', 'gossip.error.tooNew'],
    ['cooldown', 'gossip.error.cooldown'],
    ['dailyLimit', 'gossip.error.dailyLimit'],
  ]),
);

/**
 * The composer: tappable nickname chips, a counter, live hints (the same checks the server runs
 * again on submit), "Checking your post…" while the background checks run, and the result.
 * @param {{ min: number, max: number }} props
 */
export function GossipComposer({ min, max }) {
  const nicknames = useGossipNicknames();
  const [nickname, setNickname] = useState('');
  const [body, setBody] = useState('');
  const [result, setResult] = useState(/** @type {any} */ (null));
  const [error, setError] = useState('');
  const hints = useGossipHints(body);
  const { submit, isPending } = useGossipComposer();
  const mine = useMyGossipPosts({ enabled: result?.post.status === 'checking' });
  const id = useId();

  // While the background check runs, follow the post until it has an answer.
  const watched = result
    ? (mine.posts.find((/** @type {any} */ p) => p.id === result.post.id) ?? result.post)
    : null;
  useEffect(() => {
    if (result && watched && watched.status !== result.post.status) {
      setResult({ ...result, post: watched });
    }
  }, [watched, result]);

  const length = [...body.trim()].length;
  const tooShort = length > 0 && length < min;
  const canSend = nickname !== '' && length >= min && length <= max && !isPending;

  async function send() {
    setError('');
    try {
      const answer = await submit({ nickname, body: body.trim() });
      setResult(answer);
      if (answer.post.status !== 'not_published') setBody('');
    } catch (e) {
      const kind = gossipErrorKind(e);
      setError(t(/** @type {any} */ (ERROR_KEYS.get(kind) ?? 'gossip.error.generic')));
    }
  }

  if (result) {
    return (
      <div className="w-stack">
        {result.post.status === 'checking' ? (
          <Card as="section" role="status" aria-live="polite">
            <p>{t('gossip.compose.checking')}</p>
          </Card>
        ) : (
          <GossipResult post={result.post} onDone={() => setResult(null)} />
        )}
      </div>
    );
  }

  return (
    <Card as="section" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`} className="w-subtitle">
        {t('gossip.compose.title')}
      </h2>
      <div role="group" aria-labelledby={`${id}-n`}>
        <p id={`${id}-n`} className="v-field__label">
          {t('gossip.compose.nickname')}
        </p>
        <div className="w-gossip-chips">
          {(nicknames.data?.items ?? []).map((/** @type {string} */ n) => (
            <button
              key={n}
              type="button"
              className={`w-chip-button${n === nickname ? ' w-chip-button--on' : ''}`}
              aria-pressed={n === nickname}
              onClick={() => setNickname(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="w-muted">{t('gossip.compose.nicknameHint')}</p>
      </div>
      <label className="v-field">
        <span className="v-field__label">{t('gossip.compose.body')}</span>
        <textarea
          className="w-textarea"
          rows={4}
          value={body}
          maxLength={max + 50}
          onChange={(e) => setBody(e.target.value)}
          aria-describedby={`${id}-c ${id}-h`}
        />
      </label>
      <p id={`${id}-c`} className="w-muted" aria-live="off">
        {t('gossip.compose.counter', { count: length, max })}
        {tooShort ? ` · ${t('gossip.compose.tooShort', { min })}` : ''}
      </p>
      <ul id={`${id}-h`} className="w-gossip-hints" aria-live="polite">
        {hints.map((h) => (
          <li key={h.rule}>
            {t(/** @type {any} */ (HINT_KEYS[/** @type {keyof typeof HINT_KEYS} */ (h.rule)]))}
          </li>
        ))}
      </ul>
      <p className="w-muted">{t('gossip.compose.rules')}</p>
      <Button disabled={!canSend} loading={isPending} onClick={() => void send()}>
        {t('gossip.compose.submit')}
      </Button>
      {nickname === '' && length > 0 ? (
        <p className="w-muted">{t('gossip.compose.pickNickname')}</p>
      ) : null}
      {error ? <Toast tone="error" message={error} onDismiss={() => setError('')} /> : null}
    </Card>
  );
}
