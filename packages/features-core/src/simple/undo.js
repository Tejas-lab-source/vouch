// @ts-check
import { keys, undoPass } from '@vouch/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { restoreCard } from '../deck/index.js';
import { useServices } from '../react.jsx';

/** Phase 33 (Stage 5, `swipe.undo.v1`): how long Undo stays on screen after a pass. */
export const UNDO_SECONDS = 10;

/**
 * Undo the last pass for 10 seconds. Only passes are remembered, so a like can never be taken
 * back. `remember(card)` after a pass; `undo()` asks the server first and puts the card back on
 * top of the deck only when the server agreed.
 * @param {{ enabled: boolean }} options  The `swipe.undo.v1` flag.
 */
export function useUndoPass({ enabled }) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  /** @type {[import('../deck/index.js').ProfileCard | null, (c: import('../deck/index.js').ProfileCard | null) => void]} */
  const [last, setLast] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setLast(null);
  }, []);
  useEffect(() => clear, [clear]);

  const remember = useCallback(
    (/** @type {import('../deck/index.js').ProfileCard} */ card) => {
      if (!enabled) return;
      if (timer.current) clearTimeout(timer.current);
      setLast(card);
      timer.current = setTimeout(() => setLast(null), UNDO_SECONDS * 1000);
    },
    [enabled],
  );

  /** A like (or anything else) ends the chance to undo the earlier pass. */
  const forget = clear;

  const undo = useCallback(async () => {
    const card = last;
    if (!card || busy) return false;
    setBusy(true);
    try {
      const result = await undoPass(client, { body: { targetId: card.userId } });
      if (result.undone) {
        queryClient.setQueryData(keys.deck(), (/** @type {any} */ deck) =>
          restoreCard(deck, card, 0),
        );
      }
      return result.undone;
    } catch {
      return false;
    } finally {
      setBusy(false);
      clear();
    }
  }, [busy, clear, client, last, queryClient]);

  return { card: enabled ? last : null, remember, forget, undo, busy };
}
