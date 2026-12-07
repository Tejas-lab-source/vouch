// @ts-check

/** @param {any} rows @returns {any[]} */
const rowsOf = (rows) => /** @type {any[]} */ (rows);

/** @param {any} r */
const eventOf = (r) =>
  r && {
    id: r.id,
    hostId: r.host_id,
    collegeId: r.college_id,
    category: r.category,
    tier: r.tier,
    title: r.title,
    description: r.description,
    rules: r.rules,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    venueType: r.venue_type,
    localityId: r.locality_id,
    area: r.area,
    city: r.city,
    publicAddress: r.public_address,
    addressSealed: r.address_sealed,
    capacity: r.capacity,
    costKind: r.cost_kind,
    costAmount: r.cost_amount,
    alcohol: r.alcohol,
    minAge: r.min_age,
    womenOnly: r.women_only,
    audience: r.audience,
    autoApprove: r.auto_approve,
    coverUploadId: r.cover_upload_id,
    coverKey400: r.cover_key400,
    coverKey1080: r.cover_key1080,
    status: r.status,
    reviewNote: r.review_note,
    approvedBy: r.approved_by,
    cancelledReason: r.cancelled_reason,
    disabledAt: r.disabled_at,
    remindedAt: r.reminded_at,
    ratingPromptedAt: r.rating_prompted_at,
    addressNoticedAt: r.address_noticed_at,
    addressPurgedAt: r.address_purged_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

/** @param {any} r */
const applicationOf = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    hostType: r.host_type,
    status: r.status,
    bio: r.bio,
    categories: r.categories,
    agreementVersion: r.agreement_version,
    agreementAcceptedAt: r.agreement_accepted_at,
    orgName: r.org_name,
    orgContactSealed: r.org_contact_sealed,
    orgRegistrationSealed: r.org_registration_sealed,
    documentKey: r.document_key,
    decisionReason: r.decision_reason,
    decidedBy: r.decided_by,
    decidedAt: r.decided_at,
    createdAt: r.created_at,
  };

/** @param {any} r */
const hostOf = (r) =>
  r && {
    userId: r.user_id,
    hostType: r.host_type,
    bio: r.bio,
    categories: r.categories,
    agreementVersion: r.agreement_version,
    orgName: r.org_name,
    approvedAt: r.approved_at,
    pausedAt: r.paused_at,
  };

/** @param {any} r */
const joinOf = (r) =>
  r && {
    eventId: r.event_id,
    userId: r.user_id,
    status: r.status,
    hideMe: r.hide_me,
    attended: r.attended,
    safetyTipsAt: r.safety_tips_at,
    requestedAt: r.requested_at,
    decidedAt: r.decided_at,
  };

/**
 * Events' tables (Phase 23). Cross-module facts come from published views only. A private
 * address is read only by `addressSealed` and never selected into list queries.
 * @param {import('postgres').TransactionSql} tx
 */
export function createEventsStores(tx) {
  return {
    categories: {
      list: async () =>
        rowsOf(await tx`SELECT * FROM events.categories ORDER BY sort_order, key`).map((r) => ({
          key: r.key,
          label: r.label,
          labelHi: r.label_hi,
          emoji: r.emoji,
          tier: r.tier,
          enabled: r.enabled,
          sortOrder: r.sort_order,
        })),
      /** @param {string} key */
      find: async (key) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.categories WHERE key = ${key}`);
        return r
          ? {
              key: r.key,
              label: r.label,
              labelHi: r.label_hi,
              emoji: r.emoji,
              tier: r.tier,
              enabled: r.enabled,
              sortOrder: r.sort_order,
            }
          : null;
      },
      /** @param {string} key @param {any} c */
      put: async (key, c) => {
        await tx`INSERT INTO events.categories (key, label, label_hi, emoji, tier, enabled, sort_order)
          VALUES (${key}, ${c.label}, ${c.labelHi}, ${c.emoji}, ${c.tier}, ${c.enabled}, ${c.sortOrder})
          ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, label_hi = EXCLUDED.label_hi,
            emoji = EXCLUDED.emoji, tier = EXCLUDED.tier, enabled = EXCLUDED.enabled,
            sort_order = EXCLUDED.sort_order`;
      },
      /** @param {string} key */
      hasEvents: async (key) =>
        rowsOf(await tx`SELECT 1 FROM events.events WHERE category = ${key} LIMIT 1`).length > 0,
    },

    localities: {
      /** @param {{ city?: string, enabledOnly?: boolean, afterId?: string, limit: number }} q */
      list: async ({ city, enabledOnly, afterId, limit }) =>
        rowsOf(
          await tx`SELECT * FROM events.localities
            WHERE (${city ?? null}::text IS NULL OR city = ${city ?? null})
              AND (NOT ${Boolean(enabledOnly)} OR enabled)
              AND (${afterId ?? null}::uuid IS NULL OR id > ${afterId ?? null})
            ORDER BY id LIMIT ${limit}`,
        ).map((r) => ({ id: r.id, city: r.city, name: r.name, enabled: r.enabled })),
      /** @param {string} id */
      find: async (id) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.localities WHERE id = ${id}`);
        return r ? { id: r.id, city: r.city, name: r.name, enabled: r.enabled } : null;
      },
      /** @param {string} id @param {{ city: string, name: string, enabled: boolean }} l */
      put: async (id, l) => {
        await tx`INSERT INTO events.localities (id, city, name, enabled)
          VALUES (${id}, ${l.city}, ${l.name}, ${l.enabled})
          ON CONFLICT (id) DO UPDATE SET city = EXCLUDED.city, name = EXCLUDED.name,
            enabled = EXCLUDED.enabled`;
      },
    },

    hosts: {
      /** @param {string} userId */
      find: async (userId) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.hosts WHERE user_id = ${userId}`);
        return hostOf(r);
      },
      /** @param {string} userId */
      findForUpdate: async (userId) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.hosts WHERE user_id = ${userId} FOR UPDATE`,
        );
        return hostOf(r);
      },
      /** @param {any} h @param {Date} at */
      upsert: async (h, at) => {
        await tx`INSERT INTO events.hosts (user_id, host_type, bio, categories, agreement_version,
            org_name, approved_at) VALUES (${h.userId}, ${h.hostType}, ${h.bio},
            ${h.categories}, ${h.agreementVersion}, ${h.orgName ?? null}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET host_type = EXCLUDED.host_type, bio = EXCLUDED.bio,
            categories = EXCLUDED.categories, agreement_version = EXCLUDED.agreement_version,
            org_name = EXCLUDED.org_name`;
      },
      /** @param {string} userId @param {Date | null} at */
      setPaused: async (userId, at) => {
        await tx`UPDATE events.hosts SET paused_at = ${at} WHERE user_id = ${userId}`;
      },
      /** Hosts with events in the pause window. @param {Date} since @param {number} limit */
      activeIds: async (since, limit) =>
        rowsOf(
          await tx`SELECT DISTINCT host_id FROM events.events WHERE created_at >= ${since} LIMIT ${limit}`,
        ).map((r) => /** @type {string} */ (r.host_id)),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM events.hosts WHERE user_id = ${userId}`;
      },
      /** Events of a host that were approved (probation counts these). @param {string} userId */
      decidedCount: async (userId) => {
        const [r] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM events.events
            WHERE host_id = ${userId} AND approved_by IS NOT NULL`,
        );
        return r?.n ?? 0;
      },
      /** Facts for the admin queue and the host's profile. @param {string} userId */
      ratingFacts: async (userId) => {
        const [r] = rowsOf(
          await tx`SELECT count(*)::int AS n, avg(stars)::float8 AS avg
            FROM events.ratings WHERE host_id = ${userId}`,
        );
        const [h] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM events.events
            WHERE host_id = ${userId} AND status IN ('live', 'ended', 'archived')`,
        );
        return { ratingCount: r?.n ?? 0, ratingAverage: r?.n ? r.avg : null, hosted: h?.n ?? 0 };
      },
    },

    applications: {
      /** @param {any} a */
      insert: async (a) => {
        await tx`INSERT INTO events.host_applications (id, user_id, host_type, bio, categories,
            agreement_version, agreement_accepted_at, org_name, org_contact_sealed,
            org_registration_sealed, document_key, created_at)
          VALUES (${a.id}, ${a.userId}, ${a.hostType}, ${a.bio}, ${a.categories},
            ${a.agreementVersion}, ${a.agreementAcceptedAt}, ${a.orgName ?? null},
            ${a.orgContactSealed ?? null}, ${a.orgRegistrationSealed ?? null},
            ${a.documentKey ?? null}, ${a.createdAt})`;
      },
      /** @param {string} id */
      find: async (id) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.host_applications WHERE id = ${id}`);
        return applicationOf(r);
      },
      /** @param {string} id */
      findForUpdate: async (id) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.host_applications WHERE id = ${id} FOR UPDATE`,
        );
        return applicationOf(r);
      },
      /** @param {string} userId */
      latestOf: async (userId) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.host_applications WHERE user_id = ${userId}
            ORDER BY created_at DESC LIMIT 1`,
        );
        return applicationOf(r);
      },
      /** @param {{ status: string, afterId?: string, limit: number }} q */
      list: async ({ status, afterId, limit }) =>
        rowsOf(
          await tx`SELECT * FROM events.host_applications
            WHERE status = ${status} AND (${afterId ?? null}::uuid IS NULL OR id > ${afterId ?? null})
            ORDER BY id LIMIT ${limit}`,
        ).map(applicationOf),
      /** @param {string} id @param {{ status: string, reason: string | null, by: string, at: Date }} d */
      decide: async (id, d) => {
        await tx`UPDATE events.host_applications SET status = ${d.status},
            decision_reason = ${d.reason}, decided_by = ${d.by}, decided_at = ${d.at}
          WHERE id = ${id}`;
      },
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM events.host_applications WHERE user_id = ${userId}`;
      },
    },

    events: {
      /** @param {any} e */
      insert: async (e) => {
        await tx`INSERT INTO events.events (id, host_id, college_id, category, tier, title,
            description, rules, starts_at, ends_at, venue_type, locality_id, area, city,
            public_address, address_sealed, capacity, cost_kind, cost_amount, alcohol, min_age,
            women_only, audience, auto_approve, cover_upload_id, status, review_note,
            approved_by, created_at, updated_at)
          VALUES (${e.id}, ${e.hostId}, ${e.collegeId}, ${e.category}, ${e.tier}, ${e.title},
            ${e.description}, ${e.rules}, ${e.startsAt}, ${e.endsAt}, ${e.venueType},
            ${e.localityId}, ${e.area}, ${e.city}, ${e.publicAddress}, ${e.addressSealed},
            ${e.capacity}, ${e.costKind}, ${e.costAmount}, ${e.alcohol}, ${e.minAge},
            ${e.womenOnly}, ${e.audience}, ${e.autoApprove}, ${e.coverUploadId}, ${e.status},
            ${e.reviewNote ?? null}, ${e.approvedBy ?? null}, ${e.createdAt}, ${e.createdAt})`;
      },
      /** @param {string} id */
      find: async (id) => {
        const [r] = rowsOf(
          await tx`SELECT id, host_id, college_id, category, tier, title, description, rules,
              starts_at, ends_at, venue_type, locality_id, area, city, public_address, capacity,
              cost_kind, cost_amount, alcohol, min_age, women_only, audience, auto_approve,
              cover_upload_id, cover_key400, cover_key1080, status, review_note, approved_by,
              cancelled_reason, disabled_at, reminded_at, rating_prompted_at, address_purged_at,
              created_at, updated_at, NULL::bytea AS address_sealed
            FROM events.events WHERE id = ${id}`,
        );
        return eventOf(r);
      },
      /** @param {string} id */
      findForUpdate: async (id) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.events WHERE id = ${id} FOR UPDATE`);
        return eventOf(r);
      },
      /** The sealed address, read only by the reveal path and the host's own edit. @param {string} id */
      sealedAddress: async (id) => {
        const [r] = rowsOf(await tx`SELECT address_sealed FROM events.events WHERE id = ${id}`);
        return r?.address_sealed ?? null;
      },
      /** @param {string} id @param {Record<string, any>} f */
      update: async (id, f) => {
        const map = /** @type {Record<string, string>} */ ({
          status: 'status',
          reviewNote: 'review_note',
          approvedBy: 'approved_by',
          cancelledReason: 'cancelled_reason',
          disabledAt: 'disabled_at',
          remindedAt: 'reminded_at',
          ratingPromptedAt: 'rating_prompted_at',
          addressNoticedAt: 'address_noticed_at',
          addressPurgedAt: 'address_purged_at',
          addressSealed: 'address_sealed',
          coverKey400: 'cover_key400',
          coverKey1080: 'cover_key1080',
          title: 'title',
          description: 'description',
          rules: 'rules',
          startsAt: 'starts_at',
          endsAt: 'ends_at',
          venueType: 'venue_type',
          localityId: 'locality_id',
          area: 'area',
          city: 'city',
          publicAddress: 'public_address',
          capacity: 'capacity',
          costKind: 'cost_kind',
          costAmount: 'cost_amount',
          alcohol: 'alcohol',
          minAge: 'min_age',
          womenOnly: 'women_only',
          audience: 'audience',
          autoApprove: 'auto_approve',
          coverUploadId: 'cover_upload_id',
          category: 'category',
          tier: 'tier',
          updatedAt: 'updated_at',
        });
        const columns = new Map(Object.entries(map));
        const row = Object.fromEntries(
          Object.entries(f)
            .map(([k, v]) => [columns.get(k), v])
            .filter(([col]) => col !== undefined),
        );
        const cols = Object.keys(row);
        if (cols.length === 0) return;
        await tx`UPDATE events.events SET ${tx(row, ...cols)} WHERE id = ${id}`;
      },
      /**
       * Live, upcoming events for a viewer (list). No address column is selected.
       * @param {{ now: Date, tiers: string[], collegeId: string, city?: string, localityId?: string, category?: string, cost?: 'free' | 'paid', womenOk: boolean, myCollegeOnly: boolean, from?: Date, to?: Date, limit: number, after?: { startsAt: Date, id: string } }} q
       */
      listLive: async (q) =>
        rowsOf(
          await tx`SELECT e.* , NULL::bytea AS address_sealed FROM events.events e
            WHERE e.status = 'live' AND e.ends_at > ${q.now} AND e.tier = ANY(${q.tiers})
              AND (e.audience = 'all' OR e.college_id = ${q.collegeId})
              AND (NOT ${q.myCollegeOnly} OR e.college_id = ${q.collegeId})
              AND (${q.city ?? null}::text IS NULL OR e.city = ${q.city ?? null})
              AND (${q.localityId ?? null}::uuid IS NULL OR e.locality_id = ${q.localityId ?? null})
              AND (${q.category ?? null}::text IS NULL OR e.category = ${q.category ?? null})
              AND (${q.cost ?? null}::text IS NULL
                OR (${q.cost ?? null} = 'free' AND e.cost_kind = 'free')
                OR (${q.cost ?? null} = 'paid' AND e.cost_kind <> 'free'))
              AND (${q.womenOk} OR NOT e.women_only)
              AND (${q.from ?? null}::timestamptz IS NULL OR e.starts_at >= ${q.from ?? null})
              AND (${q.to ?? null}::timestamptz IS NULL OR e.starts_at < ${q.to ?? null})
              AND (${q.after?.startsAt ?? null}::timestamptz IS NULL
                OR (e.starts_at, e.id) > (${q.after?.startsAt ?? null}::timestamptz, ${q.after?.id ?? null}::uuid))
            ORDER BY e.starts_at, e.id LIMIT ${q.limit}`,
        ).map(eventOf),
      /** Events of one host or of one attendee. @param {{ userId: string, role: 'hosting' | 'going' | 'requested' | 'past', now: Date, afterStarts?: Date, afterId?: string, limit: number }} q */
      listMine: async ({ userId, role, now, afterStarts, afterId, limit }) => {
        const after = afterStarts ?? null;
        const aid = afterId ?? null;
        const rows =
          role === 'hosting'
            ? await tx`SELECT e.*, NULL::bytea AS address_sealed FROM events.events e
                WHERE e.host_id = ${userId} AND e.status <> 'archived'
                  AND (${after}::timestamptz IS NULL OR (e.starts_at, e.id) > (${after}::timestamptz, ${aid}::uuid))
                ORDER BY e.starts_at, e.id LIMIT ${limit}`
            : await tx`SELECT e.*, NULL::bytea AS address_sealed FROM events.events e
                JOIN events.joins j ON j.event_id = e.id AND j.user_id = ${userId}
                WHERE ${
                  role === 'going'
                    ? tx`j.status = 'approved' AND e.ends_at > ${now} AND e.status = 'live'`
                    : role === 'requested'
                      ? tx`j.status IN ('requested', 'waitlisted') AND e.ends_at > ${now} AND e.status = 'live'`
                      : tx`(e.ends_at <= ${now} OR e.status IN ('ended', 'cancelled'))
                          AND j.status IN ('approved', 'requested', 'waitlisted')`
                }
                  AND (${after}::timestamptz IS NULL OR (e.starts_at, e.id) > (${after}::timestamptz, ${aid}::uuid))
                ORDER BY e.starts_at, e.id LIMIT ${limit}`;
        return rowsOf(rows).map(eventOf);
      },
      /** Admin queue: high-risk first, then oldest. @param {{ tier?: string, afterCreated?: Date, afterId?: string, limit: number }} q */
      listApprovals: async ({ tier, afterCreated, afterId, limit }) =>
        rowsOf(
          await tx`SELECT e.*, NULL::bytea AS address_sealed FROM events.events e
            WHERE e.status = 'pending_approval' AND (${tier ?? null}::text IS NULL OR e.tier = ${tier ?? null})
              AND (${afterCreated ?? null}::timestamptz IS NULL
                OR (e.created_at, e.id) > (${afterCreated ?? null}::timestamptz, ${afterId ?? null}::uuid))
            ORDER BY e.created_at, e.id LIMIT ${limit}`,
        ).map(eventOf),
      /** Upcoming or running events of a host that a restriction cancels. @param {string} hostId @param {Date} now */
      openOfHost: async (hostId, now) =>
        rowsOf(
          await tx`SELECT id FROM events.events
            WHERE host_id = ${hostId} AND ends_at > ${now}
              AND status IN ('pending_moderation', 'pending_approval', 'changes_requested', 'live')`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Live events that start within the reminder window. @param {Date} now @param {Date} until */
      needReminder: async (now, until) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE status = 'live' AND reminded_at IS NULL
            AND starts_at > ${now} AND starts_at <= ${until} LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Events that ended and have no rating prompt yet. @param {Date} now */
      needRatingPrompt: async (now) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE status IN ('live', 'ended')
            AND rating_prompted_at IS NULL AND ends_at <= ${now} LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Private-venue events whose reveal window has opened and nobody was told yet. @param {Date} now @param {Date} opensBefore */
      needAddressNotice: async (now, opensBefore) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE status = 'live' AND venue_type = 'private'
            AND address_noticed_at IS NULL AND starts_at > ${now} AND starts_at <= ${opensBefore}
            LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Live events whose end has passed. @param {Date} now */
      toEnd: async (now) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE status = 'live' AND ends_at <= ${now} LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Ended events past the archive window. @param {Date} before */
      toArchive: async (before) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE status IN ('ended', 'cancelled', 'rejected')
            AND ends_at <= ${before} LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Private addresses past their purge time. @param {Date} before */
      addressesToPurge: async (before) =>
        rowsOf(
          await tx`SELECT id FROM events.events WHERE address_sealed IS NOT NULL
            AND ends_at <= ${before} LIMIT 500`,
        ).map((r) => /** @type {string} */ (r.id)),
      /** Removes the private address of every event a person hosted (account deletion). @param {string} hostId @param {Date} at */
      clearAddresses: async (hostId, at) => {
        await tx`UPDATE events.events SET address_sealed = NULL, address_purged_at = ${at}
          WHERE host_id = ${hostId} AND address_sealed IS NOT NULL`;
      },
      /** @param {string} hostId */
      ofHost: async (hostId) =>
        rowsOf(
          await tx`SELECT id, title, category, starts_at, status FROM events.events WHERE host_id = ${hostId}`,
        ).map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          startsAt: r.starts_at,
          status: r.status,
        })),
      /** Live, upcoming, visible-looking events for the feed. @param {{ now: Date, until: Date, tiers: string[], collegeId: string, city?: string, womenOk: boolean, limit: number }} q */
      feedCandidates: async (q) =>
        rowsOf(
          await tx`SELECT e.*, NULL::bytea AS address_sealed FROM events.events e
            WHERE e.status = 'live' AND e.starts_at > ${q.now} AND e.starts_at <= ${q.until}
              AND e.tier = ANY(${q.tiers})
              AND (e.audience = 'all' OR e.college_id = ${q.collegeId})
              AND (${q.city ?? null}::text IS NULL OR e.city = ${q.city ?? null})
              AND (${q.womenOk} OR NOT e.women_only)
            ORDER BY e.starts_at, e.id LIMIT ${q.limit}`,
        ).map(eventOf),
      /** Counts for the gauges and alerts. */
      queueStats: async () => {
        const [r] = rowsOf(
          await tx`SELECT
              count(*) FILTER (WHERE status = 'pending_approval')::int AS pending,
              count(*) FILTER (WHERE status = 'pending_approval' AND tier <> 'low'
                AND created_at < now() - interval '24 hours')::int AS high_risk_overdue
            FROM events.events`,
        );
        return { pending: r?.pending ?? 0, highRiskOverdue: r?.high_risk_overdue ?? 0 };
      },
    },

    joins: {
      /** @param {string} eventId @param {string} userId */
      find: async (eventId, userId) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.joins WHERE event_id = ${eventId} AND user_id = ${userId}`,
        );
        return joinOf(r);
      },
      /** @param {string} eventId @param {string} userId */
      findForUpdate: async (eventId, userId) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.joins WHERE event_id = ${eventId} AND user_id = ${userId} FOR UPDATE`,
        );
        return joinOf(r);
      },
      /** @param {{ eventId: string, userId: string, status: string, hideMe: boolean, safetyTipsAt: Date | null, at: Date }} j */
      upsert: async (j) => {
        await tx`INSERT INTO events.joins (event_id, user_id, status, hide_me, safety_tips_at, requested_at, decided_at)
          VALUES (${j.eventId}, ${j.userId}, ${j.status}, ${j.hideMe}, ${j.safetyTipsAt}, ${j.at},
            ${j.status === 'approved' ? j.at : null})
          ON CONFLICT (event_id, user_id) DO UPDATE SET status = EXCLUDED.status,
            hide_me = EXCLUDED.hide_me, safety_tips_at = COALESCE(EXCLUDED.safety_tips_at, events.joins.safety_tips_at),
            requested_at = EXCLUDED.requested_at, decided_at = EXCLUDED.decided_at`;
      },
      /** @param {string} eventId @param {string} userId @param {string} status @param {Date} at */
      setStatus: async (eventId, userId, status, at) => {
        await tx`UPDATE events.joins SET status = ${status}, decided_at = ${at}
          WHERE event_id = ${eventId} AND user_id = ${userId}`;
      },
      /** @param {string} eventId @param {string} userId @param {boolean} hideMe */
      setHide: async (eventId, userId, hideMe) => {
        await tx`UPDATE events.joins SET hide_me = ${hideMe}
          WHERE event_id = ${eventId} AND user_id = ${userId}`;
      },
      /** @param {string} eventId @param {string} userId @param {boolean} attended */
      setAttended: async (eventId, userId, attended) =>
        rowsOf(
          await tx`UPDATE events.joins SET attended = ${attended}
            WHERE event_id = ${eventId} AND user_id = ${userId} AND status = 'approved' RETURNING 1`,
        ).length,
      /** @param {string} eventId */
      countApproved: async (eventId) => {
        const [r] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM events.joins
            WHERE event_id = ${eventId} AND status = 'approved'`,
        );
        return r?.n ?? 0;
      },
      /** Approved counts for many events. @param {string[]} ids */
      countsFor: async (ids) =>
        new Map(
          rowsOf(
            await tx`SELECT event_id, count(*)::int AS n FROM events.joins
              WHERE event_id = ANY(${ids}) AND status = 'approved' GROUP BY event_id`,
          ).map((r) => [/** @type {string} */ (r.event_id), /** @type {number} */ (r.n)]),
        ),
      /** The viewer's own request on many events. @param {string} userId @param {string[]} ids */
      statusesOf: async (userId, ids) =>
        new Map(
          rowsOf(
            await tx`SELECT event_id, status FROM events.joins
              WHERE user_id = ${userId} AND event_id = ANY(${ids})`,
          ).map((r) => [/** @type {string} */ (r.event_id), /** @type {string} */ (r.status)]),
        ),
      /** @param {{ eventId: string, status: string, afterRequested?: Date, afterUser?: string, limit: number }} q */
      list: async ({ eventId, status, afterRequested, afterUser, limit }) =>
        rowsOf(
          await tx`SELECT * FROM events.joins WHERE event_id = ${eventId} AND status = ${status}
            AND (${afterRequested ?? null}::timestamptz IS NULL
              OR (requested_at, user_id) > (${afterRequested ?? null}::timestamptz, ${afterUser ?? null}::uuid))
            ORDER BY requested_at, user_id LIMIT ${limit}`,
        ).map(joinOf),
      /** The oldest waitlisted request. @param {string} eventId */
      firstWaitlisted: async (eventId) => {
        const [r] = rowsOf(
          await tx`SELECT * FROM events.joins WHERE event_id = ${eventId} AND status = 'waitlisted'
            ORDER BY requested_at, user_id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        );
        return joinOf(r);
      },
      /** Approved people of an event. @param {string} eventId */
      approvedOf: async (eventId) =>
        rowsOf(
          await tx`SELECT * FROM events.joins WHERE event_id = ${eventId} AND status = 'approved'
            ORDER BY requested_at, user_id`,
        ).map(joinOf),
      /** Requests of one person to open events, for cancel-on-leave. @param {string} userId */
      openOf: async (userId) =>
        rowsOf(
          await tx`SELECT j.event_id FROM events.joins j JOIN events.events e ON e.id = j.event_id
            WHERE j.user_id = ${userId} AND j.status IN ('requested', 'waitlisted', 'approved')
              AND e.ends_at > now()`,
        ).map((r) => /** @type {string} */ (r.event_id)),
      /** How often hosts marked this person a no-show for THIS host's events. @param {string} hostId @param {string[]} userIds */
      noShowsFor: async (hostId, userIds) =>
        new Map(
          rowsOf(
            await tx`SELECT j.user_id, count(*)::int AS n FROM events.joins j
              JOIN events.events e ON e.id = j.event_id
              WHERE e.host_id = ${hostId} AND j.user_id = ANY(${userIds}) AND j.attended = false
              GROUP BY j.user_id`,
          ).map((r) => [/** @type {string} */ (r.user_id), /** @type {number} */ (r.n)]),
        ),
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM events.joins WHERE user_id = ${userId}`;
      },
      /** @param {string} userId */
      ofUser: async (userId) =>
        rowsOf(await tx`SELECT * FROM events.joins WHERE user_id = ${userId}`).map(joinOf),
    },

    access: {
      /** @param {{ id: string, eventId: string, userId: string, role: string, at: Date }} a */
      log: async (a) => {
        await tx`INSERT INTO events.address_access_log (id, event_id, user_id, role, at)
          VALUES (${a.id}, ${a.eventId}, ${a.userId}, ${a.role}, ${a.at})`;
      },
      /** @param {{ eventId: string, afterAt?: Date, afterId?: string, limit: number }} q */
      list: async ({ eventId, afterAt, afterId, limit }) =>
        rowsOf(
          await tx`SELECT * FROM events.address_access_log WHERE event_id = ${eventId}
            AND (${afterAt ?? null}::timestamptz IS NULL OR (at, id) > (${afterAt ?? null}::timestamptz, ${afterId ?? null}::uuid))
            ORDER BY at, id LIMIT ${limit}`,
        ).map((r) => ({
          id: r.id,
          eventId: r.event_id,
          userId: r.user_id,
          role: r.role,
          at: r.at,
        })),
    },

    ratings: {
      /** @param {any} r */
      insert: async (r) =>
        rowsOf(
          await tx`INSERT INTO events.ratings (event_id, user_id, host_id, stars, tags, note, created_at)
            VALUES (${r.eventId}, ${r.userId}, ${r.hostId}, ${r.stars}, ${r.tags}, ${r.note ?? null}, ${r.at})
            ON CONFLICT DO NOTHING RETURNING 1`,
        ).length === 1,
      /** @param {string} eventId @param {string} userId */
      exists: async (eventId, userId) =>
        rowsOf(
          await tx`SELECT 1 FROM events.ratings WHERE event_id = ${eventId} AND user_id = ${userId}`,
        ).length > 0,
      /** @param {string} userId */
      ofUser: async (userId) =>
        rowsOf(await tx`SELECT * FROM events.ratings WHERE user_id = ${userId}`).map((r) => ({
          eventId: r.event_id,
          stars: r.stars,
          tags: r.tags,
          at: r.created_at,
        })),
      /** @param {string} userId */
      anonymise: async (userId) => {
        await tx`UPDATE events.ratings SET note = NULL WHERE user_id = ${userId}`;
      },
    },

    flags: {
      /** @param {any} f */
      insert: async (f) => {
        await tx`INSERT INTO events.rating_flags (id, event_id, host_id, kind, stars, note, created_at)
          VALUES (${f.id}, ${f.eventId}, ${f.hostId}, ${f.kind}, ${f.stars ?? null}, ${f.note ?? null}, ${f.at})`;
      },
      /** @param {string} id */
      findForUpdate: async (id) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.rating_flags WHERE id = ${id} FOR UPDATE`);
        return r ? flagOf(r) : null;
      },
      /** @param {{ status: string, afterId?: string, limit: number }} q */
      list: async ({ status, afterId, limit }) =>
        rowsOf(
          await tx`SELECT * FROM events.rating_flags WHERE status = ${status}
            AND (${afterId ?? null}::uuid IS NULL OR id > ${afterId ?? null})
            ORDER BY id LIMIT ${limit}`,
        ).map(flagOf),
      /** @param {string} id @param {string} note @param {string} by @param {Date} at */
      resolve: async (id, note, by, at) => {
        await tx`UPDATE events.rating_flags SET status = 'resolved', resolution_note = ${note},
          resolved_by = ${by}, resolved_at = ${at} WHERE id = ${id}`;
      },
      /** @param {string} hostId @param {string} kind */
      openOfKind: async (hostId, kind) =>
        rowsOf(
          await tx`SELECT 1 FROM events.rating_flags WHERE host_id = ${hostId} AND kind = ${kind} AND status = 'open'`,
        ).length > 0,
      openCount: async () => {
        const [r] = rowsOf(
          await tx`SELECT count(*)::int AS n,
            count(*) FILTER (WHERE kind = 'felt_unsafe' AND created_at < now() - interval '2 hours')::int AS unsafe_overdue
            FROM events.rating_flags WHERE status = 'open'`,
        );
        return { open: r?.n ?? 0, unsafeOverdue: r?.unsafe_overdue ?? 0 };
      },
    },

    settings: {
      /** @param {string} userId */
      find: async (userId) => {
        const [r] = rowsOf(await tx`SELECT * FROM events.settings WHERE user_id = ${userId}`);
        return r
          ? { hideFromFeed: r.hide_from_feed, trustedContactSealed: r.trusted_contact_sealed }
          : null;
      },
      /** @param {string} userId @param {boolean} hide @param {Buffer | null} sealed @param {Date} at */
      put: async (userId, hide, sealed, at) => {
        await tx`INSERT INTO events.settings (user_id, hide_from_feed, trusted_contact_sealed, updated_at)
          VALUES (${userId}, ${hide}, ${sealed}, ${at})
          ON CONFLICT (user_id) DO UPDATE SET hide_from_feed = EXCLUDED.hide_from_feed,
            trusted_contact_sealed = EXCLUDED.trusted_contact_sealed, updated_at = EXCLUDED.updated_at`;
      },
      /** @param {string} userId */
      erase: async (userId) => {
        await tx`DELETE FROM events.settings WHERE user_id = ${userId}`;
      },
      /** Who hides event cards from the feed, among these. @param {string[]} ids */
      hidersAmong: async (ids) =>
        rowsOf(
          await tx`SELECT user_id FROM events.settings WHERE user_id = ANY(${ids}) AND hide_from_feed`,
        ).map((r) => /** @type {string} */ (r.user_id)),
    },

    // Published views of other modules (read only).
    views: {
      /** @param {string} userId */
      user: async (userId) => {
        const [r] = rowsOf(
          await tx`SELECT id, public_id, college_id, created_at, active, phone_verified
            FROM identity.events_users_v WHERE id = ${userId}`,
        );
        return r
          ? {
              id: r.id,
              publicId: r.public_id,
              collegeId: r.college_id,
              createdAt: r.created_at,
              active: r.active,
              phoneVerified: r.phone_verified,
            }
          : null;
      },
      /** @param {string[]} publicIds */
      idsOfPublic: async (publicIds) =>
        new Map(
          rowsOf(
            await tx`SELECT id, public_id FROM identity.events_users_v WHERE public_id = ANY(${publicIds})`,
          ).map((r) => [/** @type {string} */ (r.public_id), /** @type {string} */ (r.id)]),
        ),
      /** @param {string[]} ids */
      publicIdsOf: async (ids) =>
        new Map(
          rowsOf(
            await tx`SELECT id, public_id FROM identity.events_users_v WHERE id = ANY(${ids})`,
          ).map((r) => [/** @type {string} */ (r.id), /** @type {string} */ (r.public_id)]),
        ),
      /** @param {string} userId */
      facePassed: async (userId) =>
        rowsOf(await tx`SELECT 1 FROM safety.events_face_passed_v WHERE user_id = ${userId}`)
          .length > 0,
      /** Upheld reports against a person since a date. @param {string} userId @param {Date} since */
      upheldAgainst: async (userId, since) => {
        const [a] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM safety.events_upheld_reports_v
            WHERE user_id = ${userId} AND closed_at >= ${since}`,
        );
        const [b] = rowsOf(
          await tx`SELECT count(*)::int AS n FROM safety.events_upheld_event_reports_v v
            JOIN events.events e ON e.id = v.event_id
            WHERE e.host_id = ${userId} AND v.closed_at >= ${since}`,
        );
        return (a?.n ?? 0) + (b?.n ?? 0);
      },
      /** @param {string[]} collegeIds */
      cityOfCollege: async (collegeIds) =>
        new Map(
          rowsOf(
            await tx`SELECT id, city FROM platform.colleges_v WHERE id = ANY(${collegeIds})`,
          ).map((r) => [
            /** @type {string} */ (r.id),
            /** @type {string | null} */ (r.city ?? null),
          ]),
        ),
    },
  };
}

/** @param {any} r */
function flagOf(r) {
  return {
    id: r.id,
    eventId: r.event_id,
    hostId: r.host_id,
    kind: r.kind,
    stars: r.stars,
    note: r.note,
    status: r.status,
    createdAt: r.created_at,
  };
}
