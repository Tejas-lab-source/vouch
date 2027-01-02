// @ts-check
import {
  Slot,
  useDeck,
  useDiscoverySignals,
  useFlags,
  useMyProfile,
  useSwipe,
  useUndoPass,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Heart, IconButton, icons, Skeleton, X } from '@vouch/ui-web';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';
import { CardSafetyActions } from '../../features/card-safety/CardSafetyActions.jsx';
import { useShowMatch } from '../../features/match-moment/MatchMoment.jsx';

/**
 * The deck: the top card with Like and Pass buttons, and the keyboard (← pass, → like). Cards
 * leave at once; a failed swipe puts the card back. `deck.cardBadges` items render on the card.
 */
export function DeckWidget() {
  const deck = useDeck();
  const { flush } = useDiscoverySignals();
  const showMatch = useShowMatch();
  const swipe = useSwipe({
    onMatch: ({ matchId, card }) => showMatch({ matchId, conversationId: matchId, user: card }),
  });
  const current = deck.current;
  const flags = useFlags();
  // Phase 33 (Stage 5): undo the last pass (swipe.undo.v1); like a photo or answer (likes.target.v1).
  const undo = useUndoPass({ enabled: flags['swipe.undo.v1'] === true });
  const [picked, setPicked] = useState(
    /** @type {import('@vouch/features-core').LikedItemPick | null} */ (null),
  );
  const currentId = current?.userId;
  useEffect(() => setPicked(null), [currentId]);
  const like = (/** @type {import('@vouch/features-core').ProfileCard} */ card) => {
    undo.forget();
    const pick = flags['likes.target.v1'] === true ? (picked ?? undefined) : undefined;
    return swipe.like(card, pick);
  };
  const pass = (/** @type {import('@vouch/features-core').ProfileCard} */ card) => {
    undo.remember(card);
    return swipe.pass(card);
  };

  // Signals go out every few seconds and when the page is hidden or closed (ADR 0055).
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    document.addEventListener('visibilitychange', onHide);
    globalThis.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      globalThis.removeEventListener('pagehide', flush);
    };
  }, [flush]);

  useEffect(() => {
    if (!current) return undefined;
    /** @param {KeyboardEvent} event */
    const onKey = (event) => {
      const target = /** @type {HTMLElement | null} */ (event.target);
      if (target?.closest('input, textarea, select, dialog[open]')) return;
      if (event.key === 'ArrowRight') void like(current);
      if (event.key === 'ArrowLeft') void pass(current);
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  });

  if (deck.isLoading) {
    return (
      <div aria-busy="true" aria-label={t('common.loading')}>
        <Skeleton height={420} />
      </div>
    );
  }
  if (deck.isError) {
    const incomplete = /** @type {any} */ (deck.error)?.code === 'PROFILE_INCOMPLETE';
    return (
      <EmptyState
        title={incomplete ? t('deck.incomplete') : t('common.error')}
        action={<Button onClick={() => void deck.refetch()}>{t('common.retry')}</Button>}
      />
    );
  }
  const undoBar = <Slot name="deck.undo" render={(item) => <item.component undo={undo} />} />;
  if (!current) {
    return (
      <>
        {undoBar}
        <EmptyDeck onRefresh={() => void deck.refetch()} />
      </>
    );
  }
  return (
    <section className="w-deck" aria-label={t('deck.title')}>
      <ProfileCard
        key={current.userId}
        card={current}
        track
        badges={
          <Slot name="deck.cardBadges" render={(item) => <item.component card={current} />} />
        }
        actions={<CardSafetyActions user={current} />}
      />
      <Slot
        name="deck.likePicker"
        render={(item) => <item.component card={current} picked={picked} onPick={setPicked} />}
      />
      <div className="w-deck__buttons">
        <IconButton
          icon={X}
          label={t('deck.pass')}
          variant="secondary"
          size="lg"
          onClick={() => void pass(current)}
        />
        <IconButton
          icon={Heart}
          label={t('deck.like')}
          variant="primary"
          size="lg"
          onClick={() => void like(current)}
        />
      </div>
      {undoBar}
      <p className="v-field__hint">{t('deck.keyboardHint')}</p>
      {swipe.error ? (
        <p className="v-field__error" role="alert">
          {t('common.error')}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Phase 33: no more people. Says so plainly and offers next steps: widen the age range, finish
 * the profile (while something is missing), invite friends, or check again.
 * @param {{ onRefresh: () => void }} props
 */
function EmptyDeck({ onRefresh }) {
  const navigate = useNavigate();
  const me = useMyProfile();
  const [copied, setCopied] = useState(false);
  const completion = me.data?.profileState?.completion;
  const unfinished =
    !!completion &&
    (completion.percent < 100 || completion.optional.some((item) => item.state === 'missing'));
  const invite = async () => {
    const url = globalThis.location.origin;
    const text = t('deck.empty.invite.text', { url });
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // The share sheet was closed: nothing to do.
    }
  };
  return (
    <EmptyState
      icon={icons.discover}
      title={t('deck.empty.title')}
      body={t('deck.empty.body')}
      action={
        <div className="w-empty-actions">
          <Button variant="secondary" onClick={() => navigate('/profile#age-range')}>
            {t('deck.empty.widen')}
          </Button>
          {unfinished ? (
            <Button variant="secondary" onClick={() => navigate('/profile')}>
              {t('deck.empty.finish')}
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => void invite()}>
            {t('deck.empty.invite')}
          </Button>
          <Button variant="ghost" onClick={onRefresh}>
            {t('deck.empty.refresh')}
          </Button>
          {copied ? (
            <p className="v-field__hint" role="status">
              {t('deck.empty.invite.copied')}
            </p>
          ) : null}
        </div>
      }
    />
  );
}
