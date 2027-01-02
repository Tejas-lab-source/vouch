// @ts-check
import { freeNowWaveReceived, matchCreated, ServiceError } from '@vouch/contracts';
import { canonicalPair } from '../domain/pair.js';
import { audienceAllows } from '../domain/free-now.js';

/** Phase 34 (Free now): fixed rules (the owner's plan; no env var, so nothing to misconfigure). */
export const FREE_NOW = Object.freeze({
  hourMs: 3_600_000,
  /** Fewer eligible people than this: nobody is listed and no number is given. */
  crowdMin: 3,
  /** How many free people on a campus one list looks at. */
  candidates: 200,
  /** How many people one list shows. */
  shownMax: 50,
  listsPerMinute: 30,
  wavesPerHour: 20,
  answersPerMinute: 30,
});

/** The one answer a wave ever gets. */
const WAVE_ANSWER = Object.freeze({ ok: /** @type {const} */ (true) });
const OK = WAVE_ANSWER;

/**
 * Free now (Phase 34, flag `free_now.v1`): an hour of "I'm free", the people free now on the same
 * campus, a wave and a wave back. No location of any kind. Every rule is enforced here: the
 * Discover read check both ways (`discovery.eligibleAmong`), the audience both ways, the crowd
 * rule, "only people you were shown", one wave per person per hour, and expiry checked when read.
 * @param {import('../ports.js').MatchingDeps} deps
 */
export function makeFreeNow(deps) {
  const { useCase, uow, read, identity, profiles, discovery, safety, clock, newId, lockPair } =
    deps;
  const { rateLimiter, sockets, flags } = deps;
  const shown = /** @type {import('../adapters/redis/free-shown.js').FreeShown} */ (deps.freeShown);

  /**
   * The signed-in user, active, with `free_now.v1` on for them. FEATURE_DISABLED otherwise, and
   * FEATURE_RESTRICTED for someone with an open Radar restriction (Free now replaces Radar, so a
   * person kept off Radar for how they treat people on campus is kept off Free now too; ADR 0147).
   * "I'm done" stays allowed.
   * @param {any} ctx @param {{ allowRestricted?: boolean }} [options]
   */
  async function gate(ctx, options = {}) {
    const userId = /** @type {string} */ (ctx.actor?.userId);
    const user = await identity.getUser?.(userId);
    if (!user || user.status !== 'active') throw new ServiceError('FORBIDDEN');
    const on = await flags?.isEnabledOr(
      'free_now.v1',
      /** @type {any} */ ({ userId: user.id, publicId: user.publicId, collegeId: user.collegeId }),
      false,
    );
    if (!on) throw new ServiceError('FEATURE_DISABLED');
    if (!options.allowRestricted && (await restrictedAmong([user.id])).size > 0) {
      throw new ServiceError('FEATURE_RESTRICTED');
    }
    return /** @type {{ id: string }} */ (user);
  }

  /** Who among these has an open Radar restriction (checked on every read, so it applies at once). @param {readonly string[]} ids */
  async function restrictedAmong(ids) {
    if (ids.length === 0 || !safety.restrictions) return new Set();
    return new Set(await safety.restrictions.restrictedAmong(ids, 'radar'));
  }

  /** The account's campus, or CAMPUS_REQUIRED (the app shows the campus picker). @param {string} userId */
  async function campusOf(userId) {
    const context = await identity.getUserCampusContext?.(userId);
    const campusId = context?.campus?.id ?? null;
    if (!campusId) throw new ServiceError('CAMPUS_REQUIRED');
    return /** @type {string} */ (campusId);
  }

  /** @param {{ activity: string, audience: string, endsAt: Date }} s */
  const meView = (s) => ({
    activity: /** @type {any} */ (s.activity),
    audience: /** @type {any} */ (s.audience),
    endsAt: s.endsAt.toISOString(),
  });

  /**
   * Which of these free people the viewer may see and wave at, and they the viewer: the Discover
   * read check in both directions (blocks, bans, account and profile state, privacy and college
   * rules, preferences and dealbreakers both ways, not already swiped except matches), then each
   * side's audience. Returns the rows that pass, with the public id and whether they matched.
   * @template {{ userId: string, audience: string }} R
   * @param {string} viewerId @param {string} myAudience @param {readonly R[]} rows
   * @returns {Promise<(R & { publicId: string, matched: boolean })[]>}
   */
  async function eligibleFor(viewerId, myAudience, rows) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.userId);
    const matched = await read((stores) => stores.free.matchedAmong(viewerId, ids));
    const [passed, genders, restricted] = await Promise.all([
      /** @type {NonNullable<typeof discovery.eligibleAmong>} */ (discovery.eligibleAmong)(
        viewerId,
        ids,
        { seenExempt: new Set(matched.keys()) },
      ),
      /** @type {NonNullable<typeof discovery.gendersOf>} */ (discovery.gendersOf)([
        viewerId,
        ...ids,
      ]),
      restrictedAmong(ids),
    ]);
    const myGender = genders.get(viewerId);
    return rows
      .filter((r) => {
        const isMatched = matched.has(r.userId);
        return (
          passed.has(r.userId) &&
          !restricted.has(r.userId) &&
          audienceAllows(myAudience, genders.get(r.userId), isMatched) &&
          audienceAllows(r.audience, myGender, isMatched)
        );
      })
      .map((r) => ({
        ...r,
        publicId: /** @type {string} */ (passed.get(r.userId)),
        matched: matched.has(r.userId),
      }));
  }

  /** Cards the viewer may see, by person id (privacy rules of profiles apply). @param {string} viewerId @param {readonly string[]} ids */
  async function cardsById(viewerId, ids) {
    if (ids.length === 0) return new Map();
    const cards = await profiles.getCardsFor(viewerId, ids);
    const users = await identity.getUsersByIds(ids);
    const idOf = new Map(users.map((u) => [u.publicId, u.id]));
    return new Map(
      cards
        .filter((/** @type {any} */ c) => idOf.has(c.userId))
        .map((/** @type {any} */ c) => [/** @type {string} */ (idOf.get(c.userId)), c]),
    );
  }

  const start = useCase(
    'matching.freeNowStart',
    /** @param {{ activity: string, audience: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      if (!(await profiles.isActive(user.id))) throw new ServiceError('PROFILE_INCOMPLETE');
      const campusId = await campusOf(user.id);
      const now = clock.now();
      const started = await uow.run(async ({ stores }) => {
        const row = await stores.free.start({
          userId: user.id,
          sessionId: newId(),
          campusId,
          activity: input.activity,
          audience: input.audience,
          startedAt: now,
          endsAt: new Date(now.getTime() + FREE_NOW.hourMs),
        });
        return row ?? (await stores.free.session(user.id, now));
      });
      if (!started) throw new ServiceError('CONFLICT');
      return meView(started);
    },
  );

  const end = useCase('matching.freeNowEnd', async (_input, ctx) => {
    const user = await gate(ctx, { allowRestricted: true });
    await uow.run(({ stores }) => stores.free.end(user.id, clock.now()));
    return OK;
  });

  const getView = useCase('matching.freeNowView', async (_input, ctx) => {
    const user = await gate(ctx);
    await rateLimiter?.hit([
      { key: `matching:free:list:${user.id}`, max: FREE_NOW.listsPerMinute, windowMs: 60_000 },
    ]);
    await campusOf(user.id);
    const now = clock.now();
    const me = await read((stores) => stores.free.session(user.id, now));
    if (!me) return { state: /** @type {const} */ ('not_free'), me: null, people: [], waves: [] };

    const [free, incoming, waved] = await read(async (stores) =>
      Promise.all([
        stores.free.freeOn(me.campusId, user.id, now, FREE_NOW.candidates),
        stores.free.wavesTo(user.id, me.sessionId, now),
        stores.free.wavedIn(me.sessionId),
      ]),
    );
    // Waves: the sender must still be free on this campus and still pass every rule.
    const senders = await read((stores) =>
      stores.free.sessionsOf(
        incoming.map((w) => w.senderId),
        now,
      ),
    );
    const senderById = new Map(
      senders
        .filter((s) => s.campusId === me.campusId)
        .map((s) => [s.userId, { ...s, userId: s.userId }]),
    );
    const [people, waveSenders] = await Promise.all([
      eligibleFor(user.id, me.audience, free),
      eligibleFor(user.id, me.audience, [...senderById.values()]),
    ]);
    const okSenders = new Set(waveSenders.map((s) => s.userId));
    const waves = incoming.filter(
      (w) =>
        okSenders.has(w.senderId) && senderById.get(w.senderId)?.sessionId === w.senderSessionId,
    );

    const quiet = people.length < FREE_NOW.crowdMin;
    const listed = quiet ? [] : people.slice(0, FREE_NOW.shownMax);
    const cards = await cardsById(user.id, [
      ...listed.map((p) => p.userId),
      ...waves.map((w) => w.senderId),
    ]);
    const visible = listed.filter((p) => cards.has(p.userId));
    await shown.save(
      user.id,
      me.sessionId,
      visible.map((p) => p.userId),
      me.endsAt.getTime() - now.getTime(),
    );
    return {
      state: quiet ? /** @type {const} */ ('quiet') : /** @type {const} */ ('list'),
      me: meView(me),
      people: visible.map((p) => ({
        card: cards.get(p.userId),
        activity: /** @type {any} */ (p.activity),
        until: p.endsAt.toISOString(),
        waved: waved.has(p.userId),
      })),
      waves: waves
        .filter((w) => cards.has(w.senderId))
        .map((w) => ({
          waveId: w.id,
          card: cards.get(w.senderId),
          activity: /** @type {any} */ (w.activity),
          until: w.expiresAt.toISOString(),
        })),
    };
  });

  /**
   * Makes the match for two people who both waved, under the pair lock (so two waves at the same
   * moment make one match). An active match is returned as it is; a pair that was ever unmatched,
   * or a blocked pair, gets null (the caller answers as if nothing happened).
   * @param {string} me  The one waving back.
   * @param {string} other  The one who waved first (pushed about the match).
   * @returns {Promise<string | null>}
   */
  async function matchBoth(me, other) {
    const at = clock.now();
    return uow.run(async ({ tx, stores, emit }) => {
      await lockPair(tx, me, other);
      const [low, high] = canonicalPair(me, other);
      const [blocked, existing] = await Promise.all([
        safety.blockPolicy.isBlocked(me, other, { tx }),
        stores.matches.findPair(low, high),
      ]);
      if (blocked) return null;
      if (existing) {
        if (existing.unmatchedAt || existing.anonymisedAt) return null;
        await stores.free.setMatched(me, other, existing.id);
        return existing.id;
      }
      const { match, created } = await stores.matches.createOrGet({
        id: newId(),
        userLow: low,
        userHigh: high,
        at,
      });
      if (created) {
        await emit(matchCreated, {
          matchId: match.id,
          userLow: low,
          userHigh: high,
          firstLikerId: other,
          createdAt: at.toISOString(),
          source: 'free_now',
        });
      }
      await stores.free.setMatched(me, other, match.id);
      return match.id;
    });
  }

  /**
   * `POST /v1/free-now/waves`. Not an oracle: the answer and the work are the same whoever the
   * target is. It counts only when the waver is free, the target was in the waver's latest list,
   * is still free and still passes every rule, and the waver has not waved at them this hour. A
   * wave to someone who already waved at you is a wave back (one match).
   */
  const wave = useCase(
    'matching.freeNowWave',
    /** @param {{ targetId: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await rateLimiter?.hit([
        { key: `matching:free:wave:${user.id}`, max: FREE_NOW.wavesPerHour, windowMs: 3_600_000 },
      ]);
      const now = clock.now();
      const [me, [target]] = await Promise.all([
        read((stores) => stores.free.session(user.id, now)),
        identity.getUsersByPublicIds([input.targetId]),
      ]);
      if (!me || !target || target.id === user.id) return WAVE_ANSWER;
      if (!(await shown.has(user.id, me.sessionId, target.id))) return WAVE_ANSWER;
      const [theirs] = await read((stores) => stores.free.sessionsOf([target.id], now));
      if (!theirs || theirs.campusId !== me.campusId) return WAVE_ANSWER;
      const [ok] = await eligibleFor(user.id, me.audience, [theirs]);
      if (!ok) return WAVE_ANSWER;
      const fresh = await uow.run(async ({ stores, emit }) => {
        const inserted = await stores.free.insertWave({
          id: newId(),
          senderId: user.id,
          targetId: target.id,
          sessionId: me.sessionId,
          activity: me.activity,
          at: now,
          expiresAt: me.endsAt,
        });
        if (inserted) {
          await emit(freeNowWaveReceived, {
            senderId: user.id,
            targetId: target.id,
            wavedAt: now.toISOString(),
          });
        }
        return inserted;
      });
      if (!fresh) return WAVE_ANSWER;
      const back = await read((stores) => stores.free.liveWave(target.id, user.id, now));
      if (back && !back.matchId) {
        await matchBoth(user.id, target.id).catch(() => null);
      } else {
        sockets?.emitToUser(target.id, 'free_now.changed', {});
      }
      return WAVE_ANSWER;
    },
    { idempotent: true },
  );

  /**
   * The wave to the caller, still live, from someone who still passes every rule; NOT_FOUND
   * otherwise (the same answer for every reason).
   * @param {string} userId @param {string} waveId
   */
  async function liveWaveTo(userId, waveId) {
    const now = clock.now();
    const me = await read((stores) => stores.free.session(userId, now));
    if (!me) throw new ServiceError('NOT_FOUND');
    const found = await read(async (stores) => {
      const w = /** @type {any} */ (await stores.free.findWave(waveId));
      return w && w.targetId === userId && w.expiresAt > now ? w : null;
    });
    if (!found) throw new ServiceError('NOT_FOUND');
    const [theirs] = await read((stores) => stores.free.sessionsOf([found.senderId], now));
    if (!theirs || theirs.sessionId !== found.senderSessionId) throw new ServiceError('NOT_FOUND');
    const [ok] = await eligibleFor(userId, me.audience, [theirs]);
    if (!ok) throw new ServiceError('NOT_FOUND');
    return { me, wave: found };
  }

  const waveBack = useCase(
    'matching.freeNowWaveBack',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      await rateLimiter?.hit([
        {
          key: `matching:free:answer:${user.id}`,
          max: FREE_NOW.answersPerMinute,
          windowMs: 60_000,
        },
      ]);
      const { wave: w } = await liveWaveTo(user.id, input.id);
      if (w.matchId) return { matchId: w.matchId };
      const matchId = await matchBoth(user.id, w.senderId);
      if (!matchId) throw new ServiceError('NOT_FOUND');
      return { matchId };
    },
    { idempotent: true },
  );

  /** "Not now": hidden for the caller's current hour. Never visible to the sender. */
  const dismiss = useCase(
    'matching.freeNowDismiss',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const now = clock.now();
      const me = await read((stores) => stores.free.session(user.id, now));
      if (me) await uow.run(({ stores }) => stores.free.dismiss(input.id, user.id, me.sessionId));
      return OK;
    },
  );

  /** "You both waved": the activity of the waves that made this match (only for its members). */
  const intro = useCase(
    'matching.freeNowIntro',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const activity = await read((stores) => stores.free.activityOfMatch(input.id, user.id));
      return { activity: /** @type {any} */ (activity) };
    },
  );

  return {
    freeNowStart: start,
    freeNowEnd: end,
    freeNowView: getView,
    freeNowWave: wave,
    freeNowWaveBack: waveBack,
    freeNowDismiss: dismiss,
    freeNowIntro: intro,
  };
}
