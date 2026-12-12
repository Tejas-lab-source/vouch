// @ts-check
import { deckServed, ServiceError } from '@vouch/contracts';
import { DECK } from '../domain/deck.js';
import { dayKey } from '../domain/scores.js';
import { makeColdDeck } from './cold-deck.js';

/** Reason kinds that reveal nothing beyond the always-visible preview (ADR 0083). */
const PREVIEW_SAFE_REASONS = new Set(['same_college', 'new_here', 'same_campus']);

/**
 * The read path (`GET /v1/deck`, `api.nextCards`). Never builds a deck: it pops precomputed ids,
 * drops anyone blocked, banned or no longer showable, hydrates cards, and queues a refill.
 * @param {import('../ports.js').DiscoveryDeps} deps
 */
export function makeNextCards(deps) {
  const { useCase, uow, source, decks, safety, profiles, builds, clock } = deps;
  const coldDeck = makeColdDeck(deps);
  /** Best effort: the cold path must work while Redis is down. @param {() => Promise<unknown>} fn */
  const quietly = (fn) =>
    Promise.resolve()
      .then(fn)
      .catch(() => undefined);
  /** Queueing a build waits forever on a dead Redis (BullMQ retries): never wait for it long. */
  const ENQUEUE_WAIT_MS = 300;
  /** @param {() => Promise<unknown>} fn */
  const bounded = (fn) =>
    Promise.race([
      quietly(fn),
      new Promise((resolve) => setTimeout(resolve, ENQUEUE_WAIT_MS).unref()),
    ]);
  /** After a Redis failure the next requests skip Redis for a few seconds (cold deck at once). */
  const REDIS_RETRY_MS = 5_000;
  let redisDownUntil = 0;

  /**
   * Pops up to `count` ids and keeps those that can be shown, as cards. The whole safety check is
   * one statement (`source.readCheck`, ADR 0063: active profile and account, no ban, no block in
   * either direction, not already swiped, not hidden by "only my college"); the Redis block set is
   * checked as well, and a person the check does not return is never shown. Cards come from the
   * card cache in one batch.
   * @param {string} viewerId
   * @param {number} count
   * @param {string[] | null} [from]  Ids to use instead of popping the deck (cold deck).
   */
  async function take(viewerId, count, from = null) {
    /** @type {number | null} */
    let deckVersion = null;
    /** @type {string[] | null} */
    let ids = from;
    if (ids === null) {
      const popped = await decks.popWithVersion(viewerId, count);
      ids = popped?.ids ?? null;
      deckVersion = popped?.version ?? null;
    }
    if (ids === null) return null;
    if (ids.length === 0) return { cards: [], shown: [] };
    const [check, blocked] = await Promise.all([
      source.readCheck(viewerId, ids, clock.now()),
      safety.blockPolicy.blockedAmong(viewerId, ids),
    ]);
    if (!check.viewerActive) throw new ServiceError('PROFILE_INCOMPLETE');
    // Phase 24 (ADR 0114): a deck built for older discovery settings is never served. It is
    // dropped, a build is queued, and the caller serves the cold deck (built from the current
    // settings) meanwhile. The read check filters every id by the current settings anyway.
    if (deckVersion !== null && check.version !== undefined && deckVersion !== check.version) {
      await quietly(() => decks.drop(viewerId));
      await bounded(() => builds.enqueueBuild(viewerId, 'settings_changed'));
      deps.metrics?.count(
        'vouch_deck_stale_discards_total',
        'Decks discarded because discovery settings changed while they were built or served.',
        { stage: 'serve' },
      );
      return null;
    }
    const cards = await profiles.getCardsFor(
      viewerId,
      ids.filter((id) => check.allowed.has(id) && !blocked.has(id)),
    );
    const internalOf = new Map([...check.allowed].map(([id, publicId]) => [publicId, id]));
    const shown = [];
    const kept = [];
    for (const card of cards) {
      const id = internalOf.get(card.userId);
      if (id === undefined) continue; // not from the checked set: never shown
      kept.push(check.visitors?.has(id) ? { ...card, visiting: true } : card);
      shown.push(id);
    }
    return { cards: kept, shown };
  }

  /**
   * @param {string} viewerId
   * @returns {Promise<{ cards: any[] }>}
   */
  async function nextCards(viewerId) {
    const now = clock.now();
    // The viewer's own data is only needed for the cold deck; the warm path's one safety statement
    // also checks that the viewer is active.
    /** @type {Awaited<ReturnType<typeof source.viewer>>} */
    let viewer = null;
    const viewerOf = async () => {
      viewer ??= await source.viewer(viewerId, now);
      if (!viewer) throw new ServiceError('PROFILE_INCOMPLETE');
      return viewer;
    };

    /** @type {Awaited<ReturnType<typeof take>>} */
    let first = null;
    let cold = false;
    let redisDown = now.getTime() < redisDownUntil;
    if (!redisDown) {
      try {
        first = await take(viewerId, DECK.page);
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        // Redis is unavailable (or the pop failed): serve the cold deck below.
        deps.logger.warn({ err: error, viewerId }, 'deck read failed; using the cold deck');
        redisDownUntil = now.getTime() + REDIS_RETRY_MS;
        redisDown = true;
      }
    }
    if (redisDown) cold = true;
    if (first === null) {
      // No deck yet (or it expired): build one in the background, never on this request, and
      // answer from the cold deck meanwhile (Phase 17, ADR 0058).
      if (!redisDown) await bounded(() => builds.enqueueBuild(viewerId, 'initial'));
      cold = true;
      try {
        const ids = await coldDeck(await viewerOf(), DECK.page * 2);
        first = await take(viewerId, DECK.page, ids.slice(0, DECK.page * 2));
        if (first)
          first = {
            cards: first.cards.slice(0, DECK.page),
            shown: first.shown.slice(0, DECK.page),
          };
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        deps.logger.error({ err: error, viewerId }, 'cold deck failed');
        return { cards: [] };
      }
      deps.metrics?.count('vouch_deck_cold_total', 'Decks served from the cold path.', {}, 1);
    }
    if (!first) return { cards: [] };
    let { cards, shown } = first;
    if (!cold && cards.length < DECK.page) {
      // Some ids were dropped at read time: one more pop to fill the page.
      const more = await take(viewerId, DECK.page - cards.length);
      if (more) {
        cards = [...cards, ...more.cards];
        shown = [...shown, ...more.shown];
      }
    }

    /** @type {Awaited<ReturnType<typeof decks.positions>>} */
    let where = null;
    if (shown.length > 0) {
      // Served marks and exposure counts are Redis: best effort on the cold path.
      if (cold) {
        if (!redisDown) {
          await quietly(() => decks.markServed(viewerId, shown));
          await quietly(() => decks.countExposure(shown, dayKey(now)));
        }
      } else {
        await decks.markServed(viewerId, shown);
        await decks.countExposure(shown, dayKey(now));
      }
      // Phase 16 (ADR 0054): where each card was in its deck, for learning later. Left out
      // when the deck has expired in the meantime: the impression is still recorded.
      where = cold ? null : await decks.positions(viewerId, shown).catch(() => null);
      await uow.run(({ emit }) =>
        emit(deckServed, {
          viewerId,
          targetIds: shown,
          servedAt: now.toISOString(),
          ...(where
            ? { deckBuildId: where.buildId, positions: where.positions, slots: where.slots }
            : {}),
        }),
      );
    }
    if (!cold && (await decks.remaining(viewerId)) < DECK.refillBelow) {
      await builds.enqueueBuild(viewerId, 'refill');
    }
    // Phase 17 (ADR 0059): why each card is here, from the build. A cold deck has none.
    return {
      cards: cards.map((card, i) => {
        // Phase 20 (ADR 0083): a preview card shows only reasons that name nothing from the
        // person's hidden details, whatever the build found.
        const why = (where?.why.at(i) ?? []).filter(
          (/** @type {Record<string, any>} */ r) =>
            card.view !== 'preview' || PREVIEW_SAFE_REASONS.has(r.kind),
        );
        return why.length > 0 ? { ...card, why } : card;
      }),
    };
  }

  const getDeck = useCase('discovery.getDeck', async (_input, ctx) =>
    nextCards(/** @type {string} */ (ctx.actor?.userId)),
  );

  return { nextCards, getDeck, wasServed: decks.wasServed };
}
