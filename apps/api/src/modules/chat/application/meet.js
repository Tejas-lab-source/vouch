// @ts-check
import { messageCreated, ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { meetMapOf } from '../domain/meet-maps.js';
import { messageView, otherMember } from './views.js';

/** Phase 34 (Meet here): fixed rules (owner's plan). */
export const MEET = Object.freeze({
  /** A plan closes this long after its meeting time (checked when read). */
  closeAfterMs: 2 * 3_600_000,
  /** "Pick a place to meet" needs at least this many active places on the campus. */
  minPlaces: 2,
  asksPerHour: 10,
  actionsPerMinute: 30,
});

/** @typedef {import('../adapters/pg/meet-stores.js').MeetPlanRecord} MeetPlanRecord */
/** @typedef {import('../adapters/pg/meet-stores.js').MeetPlaceRecord} MeetPlaceRecord */

/** @param {MeetPlaceRecord} p */
const placeView = (p) => ({
  id: p.id,
  name: p.name,
  note: p.note,
  spot: p.spot,
  icon: /** @type {any} */ (p.icon),
  x: Number(p.x),
  y: Number(p.y),
});

/** @param {MeetPlanRecord} plan @param {Date} now */
const isOpen = (plan, now) =>
  (plan.state === 'asked' || plan.state === 'accepted') &&
  plan.meetAt.getTime() + MEET.closeAfterMs > now.getTime();

/**
 * The state a person sees, with expiry worked out when read. Internal states `replaced` ("other
 * place") and `closed` (the chat closed) read as `cancelled`.
 * @param {MeetPlanRecord} plan @param {Date} now
 */
function stateOf(plan, now) {
  if (plan.state === 'asked' || plan.state === 'accepted')
    return isOpen(plan, now) ? plan.state : 'expired';
  if (plan.state === 'declined') return 'declined';
  return 'cancelled';
}

/**
 * Meet here (Phase 34, flag `meet_here.v1`). Two matched people on the same campus pick a busy,
 * public place from the staff list and a time; the other says OK, other place or not today; each
 * then shows only their own status. Only the two members can see or change a plan, and each can
 * change only their own status. No location of anyone is asked for, stored or shown.
 * @param {import('../ports.js').ChatDeps & {
 *   meet: { enabled: (userId: string) => Promise<boolean> },
 *   memberConversation: (id: string, userId: string) => Promise<import('../ports.js').ConversationRecord>,
 *   publicIdsOf: (ids: readonly string[]) => Promise<Map<string, string>>,
 * }} deps
 */
export function makeMeet(deps) {
  const { useCase, uow, read, sockets, rateLimiter, identity, safety, clock, newId, presence } =
    deps;
  const { memberConversation, publicIdsOf, meet: cfg } = deps;
  const stores = (/** @type {any} */ s) =>
    /** @type {ReturnType<typeof import('../adapters/pg/meet-stores.js').createMeetStores>} */ (s);

  /** @param {string} userId */
  async function requireEnabled(userId) {
    if (!(await cfg.enabled(userId))) throw new ServiceError('FEATURE_DISABLED');
  }

  /** @param {string} userId */
  const campusOf = async (userId) =>
    /** @type {string | null} */ (
      (await /** @type {any} */ (identity).getUserCampusContext?.(userId))?.campus?.id ?? null
    );

  /**
   * The campus both people share, or null (different campuses, or one has none).
   * @param {import('../ports.js').ConversationRecord} conversation
   */
  async function sharedCampus(conversation) {
    const [a, b] = await Promise.all([
      campusOf(conversation.userLow),
      campusOf(conversation.userHigh),
    ]);
    return a && a === b ? a : null;
  }

  /**
   * Both can still meet: open chat, no block either way, no ban, both accounts active.
   * @param {import('../ports.js').ConversationRecord} conversation @param {string} me
   */
  async function requireMeetable(conversation, me) {
    if (conversation.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
    const other = otherMember(conversation, me);
    const [blocked, banned, users] = await Promise.all([
      safety.blockPolicy.isBlocked(me, other),
      safety.bannedAmong([me, other]),
      identity.getUsersByIds([me, other]),
    ]);
    if (blocked || banned.size > 0) throw new ServiceError('FORBIDDEN');
    if (users.length !== 2 || users.some((u) => u.status !== 'active'))
      throw new ServiceError('FORBIDDEN');
    return other;
  }

  /**
   * The plan as one member sees it.
   * @param {MeetPlanRecord} plan @param {MeetPlaceRecord} place @param {Map<string, string>} statuses @param {string} me @param {Date} now
   */
  function planView(plan, place, statuses, me, now) {
    const them = plan.askedBy === me ? plan.askedTo : plan.askedBy;
    const accepted = stateOf(plan, now) === 'accepted';
    return {
      id: plan.id,
      place: placeView(place),
      meetAt: plan.meetAt.toISOString(),
      state: /** @type {any} */ (stateOf(plan, now)),
      askedByMe: plan.askedBy === me,
      myStatus: /** @type {any} */ ((accepted && statuses.get(me)) || 'not_left'),
      theirStatus: /** @type {any} */ ((accepted && statuses.get(them)) || 'not_left'),
    };
  }

  /** Loads the plan's place and statuses and builds both members' views. @param {any} s @param {MeetPlanRecord} plan @param {Date} now */
  async function viewsOf(s, plan, now) {
    const place = /** @type {MeetPlaceRecord} */ (await stores(s).meetPlaces.find(plan.placeId));
    const statuses = await stores(s).meetStatuses.of(plan.id);
    return {
      for: (/** @type {string} */ me) => planView(plan, place, statuses, me, now),
    };
  }

  /**
   * Posts a `meet` card in the chat under the conversation lock (it takes a seq like any
   * message, so reports and retention cover it). The body names the public place only.
   * @param {any} s @param {import('../ports.js').ConversationRecord} conversation @param {string} senderId @param {Record<string, unknown>} card
   */
  async function postCard(s, conversation, senderId, card) {
    const seq = await s.conversations.nextSeq(conversation.id);
    /** @type {import('../ports.js').MessageRecord} */
    const record = {
      conversationId: conversation.id,
      seq,
      senderId,
      clientMsgId: newId(),
      kind: 'meet',
      body: JSON.stringify(card).slice(0, 1000),
      createdAt: clock.now(),
    };
    await s.messages.insert(record);
    return record;
  }

  /**
   * After commit: the card as a chat message and each member's view of the plan.
   * @param {import('../ports.js').ConversationRecord} conversation
   * @param {import('../ports.js').MessageRecord | null} message
   * @param {{ for: (me: string) => any }} views
   */
  async function publish(conversation, message, views) {
    const members = [conversation.userLow, conversation.userHigh];
    if (message) {
      const payload = messageView(message, await publicIdsOf(members));
      for (const u of members) sockets.emitToUser(u, 'message.new', payload);
    }
    for (const u of members) {
      sockets.emitToUser(u, 'meet.update', { conversationId: conversation.id, plan: views.for(u) });
    }
  }

  /** Push for the other person (chat push rules: only when offline; no place on the lock screen). */
  async function offlinePush(
    /** @type {any} */ emit,
    /** @type {import('../ports.js').MessageRecord} */ message,
    /** @type {string} */ me,
    /** @type {string} */ other,
  ) {
    if (await presence.isOnline(other).catch(() => false)) return;
    await emit(messageCreated, {
      conversationId: message.conversationId,
      seq: message.seq,
      senderId: me,
      recipientId: other,
      kind: 'meet',
      createdAt: message.createdAt.toISOString(),
    });
  }

  const getMeet = useCase(
    'chat.getMeet',
    /** @param {{ id: string }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      await requireEnabled(me);
      const conversation = await memberConversation(input.id, me);
      const now = clock.now();
      const campus = conversation.closedAt ? null : await sharedCampus(conversation);
      return read(async (s) => {
        const places = campus ? await stores(s).meetPlaces.activeOn(campus) : [];
        const available = places.length >= MEET.minPlaces;
        const latest = await stores(s).meetPlans.latest(conversation.id);
        return {
          available,
          places: available ? places.map(placeView) : [],
          mapUrl: available && campus ? meetMapOf(campus) : null,
          plan: latest ? (await viewsOf(s, latest, now)).for(me) : null,
        };
      });
    },
  );

  const askMeet = useCase(
    'chat.askMeet',
    /** @param {{ id: string, placeId: string, inMinutes: number }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      await requireEnabled(me);
      await rateLimiter.hit([
        { key: `chat:meet:ask:${me}`, max: MEET.asksPerHour, windowMs: 3_600_000 },
      ]);
      const conversation = await memberConversation(input.id, me);
      const other = await requireMeetable(conversation, me);
      const campus = await sharedCampus(conversation);
      if (!campus) throw new ServiceError('FORBIDDEN');
      const now = clock.now();
      const result = await uow.run(async ({ stores: s, emit }) => {
        const active = await stores(s).meetPlaces.activeOn(campus);
        if (active.length < MEET.minPlaces) throw new ServiceError('FORBIDDEN');
        if (!active.some((p) => p.id === input.placeId)) throw new ServiceError('NOT_FOUND');
        const locked = await s.conversations.findForUpdate(conversation.id);
        if (!locked || locked.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
        const open = await stores(s).meetPlans.openForUpdate(conversation.id);
        if (open) {
          if (!isOpen(open, now)) await stores(s).meetPlans.setState(open.id, 'closed', now);
          // "Other place": the person asked answers with a new request, which replaces it.
          else if (open.state === 'asked' && open.askedTo === me)
            await stores(s).meetPlans.setState(open.id, 'replaced', now);
          else throw new ServiceError('CONFLICT');
        }
        /** @type {Omit<MeetPlanRecord, 'updatedAt'>} */
        const plan = {
          id: newId(),
          conversationId: conversation.id,
          placeId: input.placeId,
          askedBy: me,
          askedTo: other,
          meetAt: new Date(now.getTime() + input.inMinutes * 60_000),
          state: 'asked',
          createdAt: now,
        };
        await stores(s).meetPlans.insert(plan);
        const place = /** @type {MeetPlaceRecord} */ (active.find((p) => p.id === input.placeId));
        const message = await postCard(s, conversation, me, {
          pid: plan.id,
          c: 'ask',
          p: place.name,
          at: plan.meetAt.toISOString(),
        });
        await offlinePush(emit, message, me, other);
        const views = await viewsOf(s, { ...plan, updatedAt: now }, now);
        return { message, views };
      });
      await publish(conversation, result.message, result.views);
      return result.views.for(me);
    },
  );

  /**
   * Shared path of answer, status and cancel: the plan must belong to this chat, and the caller
   * must be a member; otherwise NOT_FOUND / NOT_A_MEMBER.
   * @param {{ id: string, planId: string }} input @param {string} me
   * @param {(s: any, plan: MeetPlanRecord, other: string, now: Date, emit: any) => Promise<Record<string, unknown> | null>} change  Returns the card to post, or null.
   */
  async function changePlan(input, me, change) {
    await requireEnabled(me);
    await rateLimiter.hit([
      { key: `chat:meet:act:${me}`, max: MEET.actionsPerMinute, windowMs: 60_000 },
    ]);
    const conversation = await memberConversation(input.id, me);
    const other = await requireMeetable(conversation, me);
    const now = clock.now();
    const result = await uow.run(async ({ stores: s, emit }) => {
      const locked = await s.conversations.findForUpdate(conversation.id);
      if (!locked || locked.closedAt) throw new ServiceError('CONVERSATION_CLOSED');
      const plan = await stores(s).meetPlans.findForUpdate(input.planId);
      if (!plan || plan.conversationId !== conversation.id) throw new ServiceError('NOT_FOUND');
      const card = await change(s, plan, other, now, emit);
      const message = card ? await postCard(s, conversation, me, { pid: plan.id, ...card }) : null;
      if (message) await offlinePush(emit, message, me, other);
      const fresh = /** @type {MeetPlanRecord} */ (
        await stores(s).meetPlans.findForUpdate(plan.id)
      );
      return { message, views: await viewsOf(s, fresh, now) };
    });
    await publish(conversation, result.message, result.views);
    return result.views.for(me);
  }

  const answerMeet = useCase(
    'chat.answerMeet',
    /** @param {{ id: string, planId: string, answer: 'ok' | 'not_today' }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      return changePlan(input, me, async (s, plan, _other, now) => {
        if (plan.askedTo !== me) throw new ServiceError('FORBIDDEN');
        if (plan.state !== 'asked' || !isOpen(plan, now)) throw new ServiceError('CONFLICT');
        const next = input.answer === 'ok' ? 'accepted' : 'declined';
        await stores(s).meetPlans.setState(plan.id, next, now);
        return { c: input.answer === 'ok' ? 'ok' : 'no' };
      });
    },
  );

  const setMeetStatus = useCase(
    'chat.setMeetStatus',
    /** @param {{ id: string, planId: string, status: 'on_the_way' | 'here' }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      return changePlan(input, me, async (s, plan, _other, now) => {
        if (plan.state !== 'accepted' || !isOpen(plan, now)) throw new ServiceError('CONFLICT');
        // Only the caller's own status can be written: the user id comes from the session.
        await stores(s).meetStatuses.set(plan.id, me, input.status, now);
        return null;
      });
    },
  );

  const cancelMeet = useCase(
    'chat.cancelMeet',
    /** @param {{ id: string, planId: string }} input */
    async (input, ctx) => {
      const me = /** @type {string} */ (ctx.actor?.userId);
      return changePlan(input, me, async (s, plan, _other, now) => {
        if (!isOpen(plan, now)) throw new ServiceError('CONFLICT');
        await stores(s).meetPlans.setState(plan.id, 'cancelled', now);
        await stores(s).meetStatuses.clear(plan.id);
        return { c: 'cancel' };
      });
    },
  );

  /**
   * The chat closed (unmatch, block, ban, deletion): the open plan closes in the same
   * transaction and its statuses go.
   * @param {any} s @param {string} conversationId @param {(fn: () => unknown) => void} afterCommit
   */
  async function closeForConversation(s, conversationId, afterCommit) {
    const now = clock.now();
    const closed = await stores(s).meetPlans.closeOpen(conversationId, now);
    if (!closed) return false;
    await stores(s).meetStatuses.clear(closed.id);
    const views = await viewsOf(s, closed, now);
    afterCommit(() => {
      for (const u of [closed.askedBy, closed.askedTo]) {
        sockets.emitToUser(u, 'meet.update', { conversationId, plan: views.for(u) });
      }
    });
    return true;
  }

  /** Nightly (chat.retentionTick): statuses of plans that are over. */
  const purgeStatuses = () =>
    uow.run(({ stores: s }) => stores(s).meetStatuses.purgeOver(clock.now()));

  // ---- Staff: places per campus (admin wraps with roles; audited here in the same tx) --------

  /** @param {MeetPlaceRecord} p @param {Map<string, string>} names */
  const adminView = (p, names) => ({
    ...placeView(p),
    campusId: p.campusId,
    campusName: names.get(p.campusId) ?? null,
    position: p.position,
    active: p.active,
    updatedAt: p.updatedAt.toISOString(),
  });

  /** Campus id → name, from identity's campus list (for staff screens only). @param {readonly string[]} ids */
  async function campusNames(ids) {
    const lookup = /** @type {any} */ (identity).campusNamesOf;
    if (typeof lookup !== 'function' || ids.length === 0) return new Map();
    return /** @type {Map<string, string>} */ (await lookup(ids));
  }

  const meetAdmin = {
    /** @param {{ campusId?: string, cursor?: string, limit?: number }} q */
    list: async (q) => {
      const limit = Math.min(Math.max(Number(q.limit ?? 50), 1), 100);
      let after = null;
      if (q.cursor) {
        try {
          after = JSON.parse(Buffer.from(q.cursor, 'base64url').toString('utf8'));
        } catch {
          throw new ServiceError('VALIDATION_FAILED');
        }
      }
      const rows = await read((s) =>
        stores(s).meetPlaces.list(q.campusId ?? null, after, limit + 1),
      );
      const page = rows.slice(0, limit);
      const names = await campusNames([...new Set(page.map((p) => p.campusId))]);
      const last = page.at(-1);
      return {
        items: page.map((p) => adminView(p, names)),
        nextCursor:
          rows.length > limit && last
            ? Buffer.from(
                JSON.stringify({ position: last.position, name: last.name, id: last.id }),
              ).toString('base64url')
            : null,
      };
    },
    /**
     * Creates (no id) or updates a place. Audited in the same transaction.
     * @param {{ id?: string, campusId: string, name: string, note: string, spot: string, icon: string, x: number, y: number, position: number, active: boolean, trail: any }} input
     */
    save: async (input) => {
      const at = clock.now();
      const row = await uow.run(async ({ stores: s, emit }) => {
        const existing = input.id ? await stores(s).meetPlaces.find(input.id) : null;
        if (input.id && !existing) throw new ServiceError('NOT_FOUND');
        const id = existing?.id ?? newId();
        const saved = await stores(s).meetPlaces.upsert({
          id,
          campusId: input.campusId,
          name: input.name,
          note: input.note,
          spot: input.spot,
          icon: input.icon,
          x: input.x,
          y: input.y,
          position: input.position,
          active: input.active,
          updatedAt: at,
        });
        await recordAudit(emit, input.trail, {
          action: existing ? 'meet.place_updated' : 'meet.place_created',
          targetType: 'meet_place',
          targetId: id,
          details: { campusId: input.campusId, active: input.active },
        });
        return saved;
      });
      const names = await campusNames([row.campusId]);
      return adminView(row, names);
    },
  };

  return {
    getMeet,
    askMeet,
    answerMeet,
    setMeetStatus,
    cancelMeet,
    closeMeetForConversation: closeForConversation,
    purgeMeetStatuses: purgeStatuses,
    meetAdmin,
  };
}
