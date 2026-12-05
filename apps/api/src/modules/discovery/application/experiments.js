// @ts-check
import { ServiceError } from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { bucketOf, pickVariant, rankerOverrides, variantsProblem } from '../domain/experiments.js';
import { dailyMetrics, fairnessReport, ratios } from '../domain/metrics.js';

const RUNNING_CACHE_MS = 30_000;
const DAY_MS = 24 * 3600 * 1000;
/** Reporter marks older than this are deleted by the nightly job. */
const REPORT_MARK_DAYS = 90;
const ymd = (/** @type {Date} */ d) => d.toISOString().slice(0, 10);

/**
 * Experiments, the daily metrics job and the monthly fairness report (Phase 17, Stage 4, ADR
 * 0062). An experiment changes only ranker weights, exploration and whether learning or
 * collaborative filtering applies; a student's variant is recorded once. A failure anywhere here
 * leaves the student in the control (the current settings) and never fails a deck build.
 * @param {import('../ports.js').DiscoveryDeps & { flags: any, metrics: any, read: (fn: (stores: any) => Promise<any>) => Promise<any> }} deps
 */
export function makeExperiments(deps) {
  const { uow, read, flags, metrics, clock, logger } = deps;

  /** @type {{ at: number, running: any }} */
  let cached = { at: 0, running: null };
  /** @type {Map<string, string>} experiment id:user → variant */
  const assigned = new Map();

  async function running() {
    const now = clock.now().getTime();
    if (now - cached.at < RUNNING_CACHE_MS) return cached.running;
    const row = await read((/** @type {any} */ stores) => stores.experiments.running());
    cached = { at: now, running: row };
    return row;
  }

  /**
   * The variant for one student's deck build, or null (the control: current settings). Records
   * the assignment the first time. The `recs.experiments` flag is the kill switch.
   * @param {string} userId
   * @returns {Promise<{ experimentId: string, variant: string, config: import('../domain/experiments.js').VariantConfig, overrides: Record<string, number> } | null>}
   */
  async function variantFor(userId) {
    try {
      if (!(await flags.isEnabledOr('recs.experiments', { userId }, true))) return null;
      const exp = await running();
      if (!exp) return null;
      /** @type {import('../domain/experiments.js').Variant[]} */
      const variants = exp.variants;
      const key = `${exp.id}:${userId}`;
      /** @type {string} */
      let variant = assigned.get(key) ?? '';
      if (!variant) {
        const chosen = pickVariant(variants, bucketOf(exp.salt, userId)).key;
        variant = /** @type {string} */ (
          await uow.run((/** @type {any} */ { stores }) =>
            stores.experiments.assign(exp.id, userId, chosen),
          )
        );
        if (assigned.size > 50_000) assigned.clear();
        assigned.set(key, variant);
      }
      const config = variants.find((v) => v.key === variant)?.config ?? {};
      return { experimentId: exp.id, variant, config, overrides: rankerOverrides(config) };
    } catch (err) {
      logger.warn({ err }, 'experiment unavailable; using the control');
      return null;
    }
  }

  const consumers = {
    /** `report.created.v1`: only the reporter and the day are kept (never the target). @param {any} p @param {{ stores: any }} scope */
    onReportCreated: (p, { stores }) =>
      stores.metrics.markReport(p.reporterId, ymd(new Date(p.createdAt))),
  };

  // --- jobs -------------------------------------------------------------------------------------

  /**
   * `discovery.metricsDaily` (every day after midnight UTC): recomputes the trailing-week metrics
   * for yesterday and the day before (a late event is picked up), per variant and for everyone.
   */
  async function metricsDaily() {
    const today = clock.now();
    const days = /** @type {[string, string]} */ ([
      ymd(new Date(today.getTime() - DAY_MS)),
      ymd(new Date(today.getTime() - 2 * DAY_MS)),
    ]);
    let rows = 0;
    /** @type {ReturnType<typeof dailyMetrics>} */
    let latest = [];
    for (const day of days) {
      const result = await uow.run(async (/** @type {any} */ { stores }) => {
        const [facts, likes, profiles] = await Promise.all([
          stores.metrics.studentFacts(day),
          stores.metrics.targetLikes(day),
          stores.metrics.profiles(),
        ]);
        const students = facts.map((/** @type {any} */ f) => ({
          variant: f.variant,
          impressions: f.impressions,
          likes: f.likes,
          swipes: f.swipes,
          matches: f.matches,
          blocks: f.blocks,
          good: f.good,
          reports: f.reports,
          inD7: f.inD7,
          returnedD7: f.returnedD7,
          inD30: f.inD30,
          returnedD30: f.returnedD30,
        }));
        const out = dailyMetrics(students, likes, profiles);
        await stores.metrics.putDaily(day, facts[0]?.experimentId ?? null, out);
        return out;
      });
      rows += result.length;
      if (day === days[0]) latest = result;
    }
    // The newest day, per variant, as gauges: the Grafana dashboard reads these.
    for (const row of latest) {
      const labels = { variant: row.variant };
      const r = ratios(row);
      const set = (
        /** @type {string} */ name,
        /** @type {string} */ help,
        /** @type {number | null} */ v,
      ) => {
        if (v !== null) metrics.setGauge(name, help, labels, v);
      };
      set(
        'vouch_recs_active_students',
        'Students who swiped in the last 7 days, by variant.',
        row.activeStudents,
      );
      set(
        'vouch_recs_good_conversations_per_student',
        'Good conversations (both replied, 10 messages) per active student, 7 days.',
        r.goodConversationsPerActiveStudent,
      );
      set(
        'vouch_recs_matches_per_100_likes',
        'Matches per 100 likes, 7 days.',
        r.matchesPer100Likes,
      );
      set(
        'vouch_recs_share_with_match',
        'Share of active students with at least one match, 7 days.',
        r.shareWithMatch,
      );
      set(
        'vouch_recs_top_decile_like_share',
        'Share of likes that went to the top 10% of profiles, 7 days.',
        row.topDecileLikeShare,
      );
      set(
        'vouch_recs_return_d7',
        'Share of new students back within 7 days.',
        row.returnD7Cohort > 0 ? row.returnD7 / row.returnD7Cohort : null,
      );
      set(
        'vouch_recs_return_d30',
        'Share of new students back within 30 days.',
        row.returnD30Cohort > 0 ? row.returnD30 / row.returnD30Cohort : null,
      );
      set(
        'vouch_recs_reports_blocks_per_1000',
        'Reports and blocks per 1,000 cards shown, 7 days.',
        r.reportsAndBlocksPer1000Impressions,
      );
    }
    await uow.run(({ stores }) => stores.metrics.pruneReportMarks(days[0], REPORT_MARK_DAYS));
    metrics.setGauge(
      'vouch_recs_metrics_computed_timestamp_seconds',
      'Unix time the daily recommendation metrics were last computed.',
      {},
      clock.now().getTime() / 1000,
    );
    logger.info({ days, rows }, 'recommendation metrics computed');
    return { days, rows };
  }

  /** `discovery.fairnessMonthly` (2nd of each month): the report for the month before. */
  async function fairnessMonthly() {
    const now = clock.now();
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 1, 1));
    const facts = await read((/** @type {any} */ stores) =>
      stores.metrics.profileFacts(ymd(from), ymd(to)),
    );
    const report = fairnessReport(
      facts.map((/** @type {any} */ f) => ({
        gender: f.gender,
        isNew: f.isNew,
        impressions: f.impressions,
        likes: f.likes,
      })),
    );
    await uow.run(({ stores }) => stores.metrics.putFairness(ymd(from), report));
    metrics.setGauge(
      'vouch_fairness_exposure_gini',
      'Gini of profile exposure, last monthly report.',
      {},
      report.exposure.gini ?? 0,
    );
    metrics.setGauge(
      'vouch_fairness_top10_like_share',
      'Share of likes to the top 10% of profiles, last monthly report.',
      {},
      report.likes.top10Share ?? 0,
    );
    metrics.setGauge(
      'vouch_fairness_new_profile_ratio',
      'Mean exposure of new profiles over others, last monthly report.',
      {},
      report.newProfiles.ratio ?? 0,
    );
    logger.info({ month: ymd(from), profiles: report.profiles }, 'fairness report computed');
    return { month: ymd(from), profiles: report.profiles };
  }

  // --- staff API (admin module calls these; admin has already checked the role) ---------------

  /** @param {any} row */
  const experimentView = (row) => ({
    id: row.id,
    name: row.name,
    hypothesis: row.hypothesis,
    status: row.status,
    variants: row.variants,
    assigned: row.assigned,
    startedAt: new Date(row.startedAt).toISOString(),
    stoppedAt: row.stoppedAt ? new Date(row.stoppedAt).toISOString() : null,
    stopNote: row.stopNote ?? null,
  });

  const admin = {
    listExperiments: async () => ({
      items: (await read((/** @type {any} */ stores) => stores.experiments.list(20))).map(
        experimentView,
      ),
    }),

    /** @param {{ name: string, hypothesis: string, variants: import('../domain/experiments.js').Variant[] }} input @param {string} staffId @param {any} trail */
    async startExperiment(input, staffId, trail) {
      const problem = variantsProblem(input.variants);
      if (problem) throw new ServiceError('VALIDATION_FAILED', { message: problem });
      const id = await uow
        .run(async (/** @type {any} */ { stores, emit }) => {
          const created = await stores.experiments.start({
            name: input.name,
            hypothesis: input.hypothesis,
            variants: input.variants,
            by: staffId,
            at: clock.now(),
          });
          await recordAudit(emit, trail, {
            action: 'experiment.started',
            targetType: 'experiment',
            targetId: created,
            details: {
              name: input.name,
              variants: input.variants.map((v) => `${v.key}:${v.weight}`),
            },
          });
          return created;
        })
        .catch((/** @type {any} */ err) => {
          // The unique index allows one running experiment.
          if (err?.code === '23505')
            throw new ServiceError('CONFLICT', { message: 'an experiment is already running' });
          throw err;
        });
      cached = { at: 0, running: null };
      const [row] = (await read((/** @type {any} */ stores) => stores.experiments.list(5))).filter(
        (/** @type {any} */ r) => r.id === id,
      );
      return experimentView(row);
    },

    /** @param {string} id @param {{ note: string }} input @param {string} staffId @param {any} trail */
    async stopExperiment(id, input, staffId, trail) {
      await uow.run(async (/** @type {any} */ { stores, emit }) => {
        const found = await stores.experiments.find(id);
        if (!found) throw new ServiceError('NOT_FOUND');
        if (found.status !== 'running')
          throw new ServiceError('CONFLICT', { message: 'the experiment already stopped' });
        await stores.experiments.stop(id, { note: input.note, by: staffId, at: clock.now() });
        await recordAudit(emit, trail, {
          action: 'experiment.stopped',
          targetType: 'experiment',
          targetId: id,
          details: { name: found.name },
        });
      });
      cached = { at: 0, running: null };
      const [row] = (await read((/** @type {any} */ stores) => stores.experiments.list(5))).filter(
        (/** @type {any} */ r) => r.id === id,
      );
      return experimentView(row);
    },

    /** @param {{ days: number }} q */
    async metrics({ days }) {
      const rows = await read((/** @type {any} */ stores) => stores.metrics.listDaily(days));
      return {
        items: rows.map((/** @type {any} */ r) => ({
          day: r.day,
          variant: r.variant,
          activeStudents: r.activeStudents,
          impressions: r.impressions,
          likes: r.likes,
          matches: r.matches,
          goodConversations: r.goodConversations,
          topDecileLikeShare: r.topDecileLikeShare,
          returnD7: r.returnD7Cohort > 0 ? r.returnD7 / r.returnD7Cohort : null,
          returnD30: r.returnD30Cohort > 0 ? r.returnD30 / r.returnD30Cohort : null,
          ...ratios(r),
        })),
      };
    },

    async fairness() {
      const rows = await read((/** @type {any} */ stores) => stores.metrics.listFairness(12));
      return {
        items: rows.map((/** @type {any} */ r) => ({ month: r.month, report: r.data })),
      };
    },
  };

  /** The student's own experiment assignments, for their data export. @param {string} userId */
  async function exportFor(userId) {
    const rows = await read((/** @type {any} */ stores) => stores.experiments.forUser(userId));
    return {
      rankingTests: rows.map((/** @type {any} */ r) => ({
        name: r.name,
        group: r.variant,
        since: new Date(r.assignedAt).toISOString(),
      })),
    };
  }

  return { variantFor, consumers, metricsDaily, fairnessMonthly, admin, exportFor };
}
