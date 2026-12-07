// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { shouldPauseHost } from '../domain/rules.js';

const DAY_MS = 86_400_000;

/**
 * Ratings, "felt unsafe" review items, host auto-pause and the admin queues (Phase 23, ADRs 0110,
 * 0111). Individual ratings are never shown: a host sees only the average.
 * @param {import('../ports.js').EventsDeps} deps @param {ReturnType<typeof import('./common.js').makeCommon>} common
 */
export function makeRatings(deps, common) {
  const { useCase, uow, read, safety, gossip, clock, newId, metrics, settings } = deps;
  const { gate } = common;

  /**
   * Pauses a host (the `events_host` restriction, queued for review) when upheld reports or a low
   * average cross the thresholds. The consumer of `feature.restricted.v1` then cancels their
   * upcoming events and tells the attendees.
   * @param {string} hostId
   */
  async function checkPause(hostId) {
    const now = clock.now();
    const since = new Date(now.getTime() - settings.pauseWindowDays * DAY_MS);
    const [upheld, facts] = await Promise.all([
      read((/** @type {any} */ s) => s.views.upheldAgainst(hostId, since)),
      read((/** @type {any} */ s) => s.hosts.ratingFacts(hostId)),
    ]);
    const why = shouldPauseHost(
      { upheld, ratingCount: facts.ratingCount, ratingAverage: facts.ratingAverage },
      {
        upheldReports: settings.pauseUpheldReports,
        minRating: settings.pauseMinRating,
        minRatings: settings.pauseMinRatings,
      },
    );
    if (!why) return null;
    const restricted = await safety.restrictions.restrictedAmong([hostId], 'events_host');
    if (restricted.length > 0) return null;
    await safety.restrictions.autoRestrict({
      userId: hostId,
      feature: 'events_host',
      reason: why === 'low_rating' ? 'Low host ratings' : 'Upheld reports against the host',
      source: 'auto',
      trigger: why === 'low_rating' ? 'anomaly' : 'reports',
    });
    await uow.run(({ stores }) =>
      stores.flags.insert({
        id: newId(),
        eventId: null,
        hostId,
        kind: why,
        stars: null,
        note: null,
        at: now,
      }),
    );
    metrics.count('vouch_events_host_pauses_total', 'Hosts paused automatically.', { why });
    return why;
  }

  const rate = useCase(
    'events.rate',
    /** @param {{ eventId: string, stars: number, tags: string[], note?: string }} input */
    async (input, ctx) => {
      const user = await gate(ctx);
      const event = await read((/** @type {any} */ s) => s.events.find(input.eventId));
      if (!event || event.hostId === user.id) throw new ServiceError('NOT_FOUND');
      const join = await read((/** @type {any} */ s) => s.joins.find(input.eventId, user.id));
      // Only people who were approved and not marked as no-shows can rate.
      if (!join || join.status !== 'approved' || join.attended === false)
        throw new ServiceError('FORBIDDEN');
      const now = clock.now();
      const until = new Date(event.endsAt.getTime() + settings.ratingDays * DAY_MS);
      if (event.endsAt > now || now > until) throw new ServiceError('FORBIDDEN');
      if (input.note) {
        const verdict = await gossip.moderateText(user.collegeId, input.note);
        if (verdict !== 'pass') throw new ServiceError('EVENT_TEXT_REJECTED');
      }
      const tags = [...new Set(input.tags)];
      const inserted = await uow.run(async ({ stores }) => {
        const ok = await stores.ratings.insert({
          eventId: event.id,
          userId: user.id,
          hostId: event.hostId,
          stars: input.stars,
          tags,
          note: input.note ?? null,
          at: now,
        });
        if (ok && tags.includes('felt_unsafe')) {
          // Straight to a person: an admin review item, no waiting for a threshold.
          await stores.flags.insert({
            id: newId(),
            eventId: event.id,
            hostId: event.hostId,
            kind: 'felt_unsafe',
            stars: input.stars,
            note: input.note ?? null,
            at: now,
          });
        }
        return ok;
      });
      if (!inserted) throw new ServiceError('CONFLICT');
      metrics.count('vouch_events_ratings_total', 'Host ratings.', {
        stars: String(input.stars),
        unsafe: String(tags.includes('felt_unsafe')),
      });
      await checkPause(event.hostId);
      return { ok: /** @type {const} */ (true) };
    },
  );

  /** @param {any} f */
  async function flagView(f) {
    const pub = await common.publicIds([f.hostId]);
    return {
      flagId: f.id,
      eventId: f.eventId,
      hostId: pub.get(f.hostId) ?? '',
      kind: f.kind,
      stars: f.stars ?? null,
      note: f.note ?? null,
      status: f.status,
      createdAt: f.createdAt.toISOString(),
    };
  }

  const admin = {
    /** @param {{ status: string, cursor?: string, limit: number }} q */
    async listFlags(q) {
      const rows = await read((/** @type {any} */ s) =>
        s.flags.list({ status: q.status, afterId: q.cursor, limit: q.limit + 1 }),
      );
      const page = rows.slice(0, q.limit);
      return {
        items: await Promise.all(page.map(flagView)),
        nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
    /** @param {{ id: string, note: string, pauseHost: boolean, staffId: string, trail: any }} input */
    async resolveFlag(input) {
      const at = clock.now();
      const flag = await uow.run(async ({ stores, emit }) => {
        const f = await stores.flags.findForUpdate(input.id);
        if (!f) throw new ServiceError('NOT_FOUND');
        if (f.status !== 'open') throw new ServiceError('CONFLICT');
        await stores.flags.resolve(f.id, input.note, input.staffId, at);
        await recordAudit(emit, input.trail, {
          action: 'events.rating_flag.resolved',
          targetType: 'event_flag',
          targetId: f.id,
          details: { kind: f.kind, pauseHost: input.pauseHost },
        });
        return f;
      });
      if (input.pauseHost) {
        try {
          await safety.restrictions.create({
            userId: flag.hostId,
            feature: 'events_host',
            reason: `Admin review: ${flag.kind}`,
            source: 'admin',
            trigger: 'admin',
            actorId: input.staffId,
            trail: input.trail,
          });
        } catch (err) {
          if (!(err instanceof ServiceError && err.code === 'CONFLICT')) throw err;
        }
      }
      return flagView({ ...flag, status: 'resolved' });
    },
  };

  return { rate, checkPause, admin };
}
