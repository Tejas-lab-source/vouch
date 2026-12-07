// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { SYSTEM_ACTOR_ID } from '../domain/reports.js';

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const PUBLIC_ID = /^[A-Za-z0-9_-]{16,32}$/;
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * @typedef {{ ackHours: number, resolveDays: number, takedownHours: number, urgentHours: number, nciiHours: number }} GrievanceSettings
 */

/**
 * How long a grievance may take (owner, section 9 answer 1): intimate images and
 * impersonation 2 h, a takedown order 3 h, urgent complaints 36 h, the rest 7 days.
 * @param {string} kind @param {Date} at @param {GrievanceSettings} s
 */
export function grievanceDueAt(kind, at, s) {
  const ms =
    kind === 'intimate_image' || kind === 'impersonation'
      ? s.nciiHours * HOUR_MS
      : kind === 'takedown_order'
        ? s.takedownHours * HOUR_MS
        : kind === 'urgent'
          ? s.urgentHours * HOUR_MS
          : s.resolveDays * DAY_MS;
  return new Date(at.getTime() + ms);
}

/**
 * The Vouch public id in what the complainant typed (a profile link or the id), or null.
 * @param {string | undefined} target
 */
export function publicIdIn(target) {
  if (!target) return null;
  const parts = target.split(/[\s/?#=&]+/).filter(Boolean);
  return parts.reverse().find((p) => PUBLIC_ID.test(p)) ?? null;
}

/**
 * The public grievance and takedown form (Phase 15A, ADR 0037). No account is needed; it is
 * protected by Turnstile and per-IP and per-address limits. The complainant's email is stored
 * sealed and opened only to reply (logged). Intimate images and impersonation that name a
 * profile become an in-app report from the system (`via: public_form`), so "disable first"
 * applies at once (ADR 0033).
 * @param {import('../ports.js').SafetyDeps & { grievances: GrievanceSettings, pii: any, tokens: any, fileReport: (report: any) => Promise<string>, identity: any, profiles: any }} deps
 */
export function makeGrievances(deps) {
  const { useCase, uow, read, identity, profiles, clock, pii, rateLimiter, logger } = deps;
  const newId = /** @type {() => string} */ (deps.newId);
  /** @type {GrievanceSettings} */
  const settings = deps.grievances;
  /** @param {string} id */
  const aad = (id) => `safety.grievance:${id}`;

  /** A short reference for the complainant: G- and 8 unambiguous characters. */
  const newReference = () => {
    const bytes = Buffer.from(deps.tokens.randomToken(), 'base64url');
    const out = [...bytes.subarray(0, 8)].map((n) => ALNUM.charAt(n % ALNUM.length)).join('');
    return `G-${out.padEnd(8, 'A')}`;
  };

  /** @param {{ reference: string, resolveDueAt: Date, kind: string }} g */
  const ackText = (g) =>
    [
      `We received your complaint. Your reference is ${g.reference}.`,
      g.kind === 'intimate_image' || g.kind === 'impersonation'
        ? 'If it names a Vouch profile, that profile is hidden now, and a person reviews it within 2 hours.'
        : `We will reply by ${g.resolveDueAt.toUTCString()}.`,
      'Do not reply to this email with images. If you are in danger, call 112. For cyber crime, call 1930 or visit cybercrime.gov.in.',
    ].join('\n\n');

  const submitGrievance = useCase(
    'safety.submitGrievance',
    /** @param {{ kind: string, email: string, name?: string, target?: string, description: string, orderReference?: string, turnstileToken: string }} input */
    async (input, ctx) => {
      const ip = ctx.ip ?? 'unknown';
      await rateLimiter.hit([{ key: `safety:grievance:ip:${ip}`, max: 10, windowMs: HOUR_MS }], {
        failClosed: true,
      });
      if (!(await identity.verifyCaptcha(input.turnstileToken, ip))) {
        throw new ServiceError('CAPTCHA_FAILED');
      }
      const email = input.email.trim().toLowerCase();
      const emailKey = deps.tokens.hash(email).toString('hex').slice(0, 32);
      await rateLimiter.hit(
        [{ key: `safety:grievance:email:${emailKey}`, max: 5, windowMs: DAY_MS }],
        { failClosed: true },
      );
      const publicId = publicIdIn(input.target);
      const [target] = publicId ? await identity.getUsersByPublicIds([publicId]) : [];
      const id = newId();
      const at = clock.now();
      const row = {
        id,
        reference: newReference(),
        kind: input.kind,
        targetUserId: target?.id ?? null,
        targetText: input.target ?? null,
        description: input.description,
        orderReference: input.orderReference ?? null,
        contactName: input.name ?? null,
        contactEmailEnc: pii.seal(email, aad(id)),
        ackDueAt: new Date(at.getTime() + settings.ackHours * HOUR_MS),
        resolveDueAt: grievanceDueAt(input.kind, at, settings),
        at,
      };
      await uow.run(({ stores }) => stores.grievances.insert(row));

      // Intimate images and impersonation naming a profile: disabled at once (ADR 0033).
      if (target && (input.kind === 'intimate_image' || input.kind === 'impersonation')) {
        const reportId = await deps.fileReport({
          reporterId: SYSTEM_ACTOR_ID,
          targetId: target.id,
          context: 'profile',
          reason: input.kind === 'impersonation' ? 'fake_profile' : 'intimate_image',
          photosAreMine: input.kind === 'impersonation',
          note: `Public form ${row.reference}`,
          evidence: {
            card: await profiles.getStaffCard(target.id),
            messages: [],
            note: `Public form ${row.reference}`,
          },
          via: 'public_form',
        });
        await uow.run(({ stores }) => stores.grievances.linkReport(id, reportId));
      }

      // The acknowledgement goes at once; a failure is retried by the SLA tick.
      let acknowledged = false;
      try {
        await identity.sendNotice({
          to: email,
          subject: `Vouch: we received your complaint (${row.reference})`,
          text: ackText(row),
        });
        await uow.run(({ stores }) => stores.grievances.markAcknowledged(id, clock.now()));
        acknowledged = true;
      } catch (err) {
        logger.warn({ err, grievanceId: id }, 'grievance acknowledgement failed; retried later');
      }
      return {
        reference: row.reference,
        acknowledged,
        resolveDueAt: row.resolveDueAt.toISOString(),
      };
    },
    { authz: 'public' },
  );

  /**
   * Opens the complainant's email (logged) and sends a notice.
   * @param {any} g @param {string} subject @param {string} text @param {string | null} staffId
   */
  async function notify(g, subject, text, staffId) {
    const email = await uow.run(async ({ stores }) => {
      await stores.path2.logPiiAccess({
        subjectId: g.id,
        kind: 'grievance_email',
        purpose: 'grievance',
        actorType: staffId ? 'staff' : 'system',
        actorId: staffId,
        reference: g.reference,
        at: clock.now(),
      });
      return pii.open(g.contactEmailEnc, aad(g.id)).toString('utf8');
    });
    await identity.sendNotice({ to: email, subject, text });
  }

  /** @param {any} g @param {(id: string) => string | null} pub */
  const view = (g, pub) => ({
    grievanceId: g.id,
    reference: g.reference,
    kind: g.kind,
    targetUserId: g.targetUserId ? pub(g.targetUserId) : null,
    targetText: g.targetText,
    description: g.description,
    orderReference: g.orderReference,
    status: g.status,
    ackDueAt: g.ackDueAt.toISOString(),
    resolveDueAt: g.resolveDueAt.toISOString(),
    acknowledgedAt: g.acknowledgedAt?.toISOString() ?? null,
    resolvedAt: g.resolvedAt?.toISOString() ?? null,
    reportId: g.reportId,
    createdAt: g.createdAt.toISOString(),
  });

  /** @param {any[]} rows */
  async function publicIds(rows) {
    const ids = [...new Set(rows.map((r) => r.targetUserId).filter(Boolean))];
    const users = ids.length > 0 ? await identity.getUsersByIds(ids) : [];
    const map = new Map(users.map((/** @type {any} */ u) => [u.id, u.publicId]));
    return (/** @type {string} */ id) => map.get(id) ?? null;
  }

  /** @param {{ status: string, cursor?: string, limit?: number }} q */
  async function listGrievances({ status, cursor, limit = 20 }) {
    const offset = cursor ? Number.parseInt(Buffer.from(cursor, 'base64url').toString(), 10) : 0;
    if (!Number.isInteger(offset) || offset < 0) {
      throw new ServiceError('VALIDATION_FAILED', { message: 'Invalid cursor.' });
    }
    const rows = await read((stores) =>
      stores.grievances.list({ status, offset, limit: limit + 1 }),
    );
    const page = rows.slice(0, limit);
    const pub = await publicIds(page);
    return {
      items: page.map((/** @type {any} */ g) => view(g, pub)),
      nextCursor:
        rows.length > limit ? Buffer.from(String(offset + limit)).toString('base64url') : null,
    };
  }

  /**
   * @param {string} id @param {{ outcome: 'resolved' | 'rejected', note: string }} input
   * @param {string} staffId @param {any} trail
   */
  async function resolveGrievance(id, { outcome, note }, staffId, trail) {
    const at = clock.now();
    const row = await uow.run(async ({ stores, emit }) => {
      const g = await stores.grievances.findForUpdate(id);
      if (!g) throw new ServiceError('NOT_FOUND');
      if (g.status !== 'open') throw new ServiceError('CONFLICT');
      await stores.grievances.resolve(id, { status: outcome, note, staffId, at });
      await recordAudit(emit, trail, {
        action: `grievance.${outcome}`,
        targetType: 'grievance',
        targetId: id,
      });
      return { ...g, status: outcome, resolvedAt: at };
    });
    await notify(
      row,
      `Vouch: your complaint ${row.reference} was ${outcome === 'resolved' ? 'resolved' : 'reviewed'}`,
      `${note}\n\nIf you are not satisfied, you can write to our grievance officer, or complain to the Data Protection Board of India.`,
      staffId,
    ).catch((err) => logger.error({ err, grievanceId: id }, 'grievance outcome email failed'));
    return view(row, await publicIds([row]));
  }

  /** Every 5 minutes: unsent acknowledgements are retried; overdue counts for Grafana. */
  async function tick() {
    const now = clock.now();
    const pending = await read((stores) => stores.grievances.unacknowledged(50));
    let acknowledged = 0;
    for (const g of pending) {
      try {
        await notify(g, `Vouch: we received your complaint (${g.reference})`, ackText(g), null);
        await uow.run(({ stores }) => stores.grievances.markAcknowledged(g.id, clock.now()));
        acknowledged += 1;
      } catch (err) {
        logger.warn({ err, grievanceId: g.id }, 'grievance acknowledgement retry failed');
      }
    }
    const overdue = await read((stores) => stores.grievances.overdue(now));
    deps.metrics?.setGauge(
      'vouch_grievances_overdue',
      'Phase 15A: open grievances past their deadline (2 h, 3 h, 36 h or 7 days by kind).',
      {},
      overdue,
    );
    return { acknowledged, overdue };
  }

  return { submitGrievance, listGrievances, resolveGrievance, tick };
}
