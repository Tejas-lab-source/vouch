// @ts-check
import { coverFaceStep } from '../application/cover-face.js';
import { createHash, randomBytes } from 'node:crypto';
import { makeSafetyExport } from '../application/export.js';
import { PIPELINES } from '@vouch/contracts';
import { makeBans, makeBlocks } from '../application/blocks.js';
import { CONTENT_CHECKS, imageModerationStep } from '../application/content-checks.js';
import {
  CONTENT_ACTION,
  CONTENT_EVIDENCE,
  makeContentReports,
} from '../application/content-reports.js';
import { makeModeration, REPORT_EVIDENCE } from '../application/moderation.js';
import { makeRestrictions } from '../application/restrictions.js';
import { makeRadarReports } from '../application/radar-reports.js';
import { reporterWeight } from '../domain/radar-reports.js';
import { makeCases } from '../application/cases.js';
import { makeGrievances } from '../application/grievances.js';
import { makePath2 } from '../application/path2.js';
import { createPiiCrypto } from '../../../platform/pii-crypto.js';
import { createDevFaceVerification } from './face/dev.js';
import { createRekognitionFaceVerification } from './face/rekognition.js';
import { createOffFaceVerification } from './face/off.js';
import { createDevModeration } from './moderation/dev.js';
import { createManualModeration } from './moderation/manual.js';
import { createRekognitionModeration } from './moderation/rekognition.js';
import { createSafetyStores } from './pg/stores.js';
import { createBlockCache } from './redis/block-cache.js';

const definedOn = new WeakSet();

/**
 * @param {import('../../../platform/config.js').Config} config
 * @returns {import('../ports.js').ModerationProvider}
 */
function moderationProvider(config) {
  if (config.MODERATION_PROVIDER === 'dev') return createDevModeration();
  if (config.MODERATION_PROVIDER === 'manual') return createManualModeration();
  if (config.MODERATION_PROVIDER === 'rekognition') {
    return createRekognitionModeration({
      region: config.MODERATION_AWS_REGION,
      accessKeyId: String(config.MODERATION_AWS_ACCESS_KEY_ID),
      secretAccessKey: String(config.MODERATION_API_KEY),
      endpoint: config.MODERATION_ENDPOINT,
      minConfidence: config.MODERATION_REVIEW_CONFIDENCE,
      faceAgeCheck: config.MODERATION_FACE_AGE_CHECK,
    });
  }
  throw new Error(`MODERATION_PROVIDER ${config.MODERATION_PROVIDER} is not supported`);
}

/**
 * The face verification provider (ADR 0032): Rekognition with the owner's `vouch-face` key,
 * the deterministic dev adapter otherwise (refused in production by the env contract).
 * @param {import('../../../platform/config.js').Config} config
 * @returns {import('../ports.js').FaceVerification}
 */
function faceProvider(config) {
  if (config.FACE_PROVIDER === 'rekognition') {
    return createRekognitionFaceVerification({
      region: config.FACE_AWS_REGION ?? 'ap-south-1',
      accessKeyId: String(config.FACE_AWS_ACCESS_KEY_ID),
      secretAccessKey: String(config.FACE_AWS_SECRET_ACCESS_KEY),
      collectionId: config.FACE_COLLECTION_ID ?? 'vouch-faces',
      clientRoleArn: String(config.FACE_LIVENESS_CLIENT_ROLE_ARN),
      ...(config.FACE_ENDPOINT ? { endpoint: config.FACE_ENDPOINT } : {}),
    });
  }
  if (config.FACE_PROVIDER === 'off') return createOffFaceVerification();
  return createDevFaceVerification();
}

/**
 * Builds safety's dependencies and defines the chain it owns.
 * @param {any} ctx  Registry context; optional `overrides.safety.moderation`.
 * @returns {import('../ports.js').SafetyDeps}
 */
export function buildSafetyDeps(ctx) {
  const { config, db, redis, clock, logger, pipelines } = ctx;
  if (!definedOn.has(pipelines)) {
    for (const name of [CONTENT_CHECKS, REPORT_EVIDENCE, CONTENT_EVIDENCE, CONTENT_ACTION]) {
      const definition = new Map(Object.entries(PIPELINES)).get(name);
      if (!definition) throw new Error(`pipeline ${name} is not in the contracts`);
      pipelines.define(name, {
        failClosed: definition.failClosed,
        stepTimeoutMs: definition.stepTimeoutMs,
      });
    }
    definedOn.add(pipelines);
  }
  return {
    searchRestrictCount: config.SEARCH_ANOMALY_RESTRICT_COUNT ?? 3,
    useCase: ctx.useCase,
    uow: ctx.unitOfWork('safety', createSafetyStores),
    read: (fn) => db.read('safety', (/** @type {any} */ tx) => fn(createSafetyStores(tx))),
    storesFor: createSafetyStores,
    blockCache: createBlockCache({ redis: redis.command }),
    identity: ctx.deps.identity,
    profiles: ctx.deps.profiles,
    media: ctx.deps.media,
    pipelines,
    rateLimiter: ctx.rateLimiter,
    redis: redis.command,
    newId: ctx.newId,
    settings: {
      autohideReporters: config.REPORT_AUTOHIDE_REPORTERS,
      autohideDays: config.REPORT_AUTOHIDE_DAYS,
      radarAutorestrictReports: config.RADAR_AUTORESTRICT_REPORTS ?? 3,
      radarAutorestrictDays: config.RADAR_AUTORESTRICT_DAYS ?? 7,
      reportsPerDay: config.REPORTS_PER_DAY,
      rejectionsForReview: config.PHOTO_REJECTIONS_FOR_REVIEW,
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
    },
    moderation: ctx.overrides?.safety?.moderation ?? moderationProvider(config),
    photoCheckDailyCap: config.PHOTO_CHECK_DAILY_CAP ?? 1000,
    thresholds: {
      rejectConfidence: config.MODERATION_REJECT_CONFIDENCE,
      reviewConfidence: config.MODERATION_REVIEW_CONFIDENCE,
      minorAge: config.MODERATION_MINOR_AGE,
    },
    clock,
    logger: logger.child({ module: 'safety' }),
    // Phase 15A: priority-case gauges (Grafana alerts).
    metrics: ctx.metrics,
    // Phase 15A, Path 2 (ADR 0032).
    face: ctx.overrides?.safety?.face ?? faceProvider(config),
    tokens: {
      randomToken: () => randomBytes(32).toString('base64url'),
      hash: (token) => createHash('sha256').update(token).digest(),
    },
    pii: createPiiCrypto({
      keyId: config.PII_KEY_ID ?? 'k1',
      key: config.PII_ENCRYPTION_KEY,
      retired: config.PII_RETIRED_KEYS ?? [],
    }),
    cases: {
      sla: {
        nciiActionHours: config.NCII_ACTION_HOURS ?? 2,
        nciiAlertHours: config.NCII_ALERT_HOURS ?? 1,
        priorityReviewHours: config.PRIORITY_REVIEW_HOURS ?? 24,
        priorityAlertHours: config.PRIORITY_ALERT_HOURS ?? [12, 20],
      },
      reporterMinAccountDays: config.REPORTER_MIN_ACCOUNT_DAYS ?? 3,
      investigateReporters: config.REPORT_INVESTIGATE_REPORTERS ?? 5,
      investigateDays: config.REPORT_INVESTIGATE_DAYS ?? 30,
      burstHours: config.REPORT_BURST_HOURS ?? 24,
      burstLinked: config.REPORT_BURST_LINKED ?? 3,
      falseReports: {
        warnAfter: config.FALSE_REPORT_WARN_AFTER ?? 2,
        limitAfter: config.FALSE_REPORT_LIMIT_AFTER ?? 3,
      },
      requestVerificationDays: config.REQUEST_VERIFICATION_DAYS ?? 10,
      limitedReportsPerDay: 1,
    },
    // Phase 15A, Stage 5 (ADR 0037).
    grievances: {
      ackHours: config.GRIEVANCE_ACK_HOURS ?? 24,
      resolveDays: config.GRIEVANCE_RESOLVE_DAYS ?? 7,
      takedownHours: config.TAKEDOWN_ORDER_HOURS ?? 3,
      urgentHours: config.URGENT_COMPLAINT_HOURS ?? 36,
      nciiHours: config.NCII_ACTION_HOURS ?? 2,
    },
    path2: {
      matchSimilarity: config.FACE_MATCH_SIMILARITY ?? 95,
      duplicateSimilarity: config.FACE_DUPLICATE_SIMILARITY ?? 90,
      livenessMinConfidence: config.LIVENESS_MIN_CONFIDENCE ?? 90,
      attemptsPerDay: config.FACE_CHECK_ATTEMPTS_PER_DAY ?? 3,
      // Phase 30 (owner correction A5): provider errors count here, not in the attempts.
      sessionsPerDay: config.FACE_SESSIONS_PER_DAY ?? 10,
      // Phase 32 (ADR 0145): the service-wide daily cap, counted before AWS is called.
      dailyCap: config.FACE_DAILY_CAP ?? 200,
      minorAge: config.MODERATION_MINOR_AGE ?? 18,
      // Phase 30 (owner fix 3): the low end of the age estimate a face sign-up needs to be
      // activated automatically (otherwise a person reviews it).
      faceSignupMinAgeLow: config.FACE_SIGNUP_MIN_AGE_LOW ?? 18,
      webLinkTtlMinutes: config.FACE_WEB_FALLBACK_TTL_MINUTES ?? 15,
      pendingFrameMaxDays: config.PENDING_FRAME_MAX_DAYS ?? 30,
      uploadMaxBytes: config.UPLOAD_MAX_BYTES,
      webAppUrl: config.WEB_APP_URL ?? config.CORS_ORIGINS?.at(0) ?? 'http://localhost:5173',
    },
  };
}

/** @param {import('../ports.js').SafetyDeps} deps */
export function buildSafetyHandlers(deps) {
  const blocks = makeBlocks(deps);
  const cases = makeCases(/** @type {any} */ (deps));
  /** @type {any} */ (deps).casesFlow = { flow: cases, settings: /** @type {any} */ (deps).cases };
  const path2Flow = makePath2(/** @type {any} */ (deps));
  /** @type {any} */ (deps).path2Flow = path2Flow;
  const moderation = makeModeration(/** @type {any} */ (deps));
  // Phase 18 (ADR 0069): per-feature restrictions.
  const restrictions = makeRestrictions(/** @type {any} */ (deps));
  // Phase 18 (ADR 0071): reports from Radar cards feed the restriction (weighted by standing).
  /** @type {any} */ (deps).radarReports = makeRadarReports(
    /** @type {any} */ (deps),
    restrictions,
  );
  // Phase 15B (ADR 0041): reports on posts and clubs.
  const contentReports = makeContentReports(/** @type {any} */ (deps));
  const grievances = makeGrievances(
    /** @type {any} */ ({ ...deps, fileReport: moderation.fileReport }),
  );
  return {
    ...path2Flow,
    ...cases,
    // The 5-minute tick also retries grievance acknowledgements and counts overdue ones.
    slaTick: async () => {
      const base = { ...(await cases.slaTick()), grievances: await grievances.tick() };
      // Phase 18: the size of the Radar restriction review queue (Grafana alert).
      const pending = await deps.read((/** @type {any} */ stores) =>
        stores.restrictions.pendingReviewCount(),
      );
      /** @type {any} */ (deps).metrics?.setGauge(
        'vouch_radar_restrictions_review_pending',
        'Phase 18: automatic Radar restrictions waiting for a moderator to keep or lift them.',
        {},
        pending,
      );
      return base;
    },
    submitGrievance: grievances.submitGrievance,
    reportContent: contentReports.reportContent,
    grievanceRetention: () =>
      deps.uow.run(({ stores }) =>
        /** @type {any} */ (stores).grievances.purgeClosed(
          new Date(deps.clock.now().getTime() - 365 * 86_400_000),
        ),
      ),
    ...blocks,
    bans: makeBans(deps),
    contentStep: imageModerationStep(deps),
    coverStep: coverFaceStep(deps),
    ...withRestrictions(
      withContentReports(
        withGrievances(withCases(withImages(moderation, path2Flow), cases), grievances),
        contentReports,
      ),
      restrictions,
      deps,
    ),
    restrictions: {
      restrictedAmong: restrictions.restrictedAmong,
      autoRestrict: restrictions.autoRestrict,
      // Phase 23: events lets staff pause a host from a rating flag (audited by the caller).
      create: restrictions.create,
    },
    /**
     * Phase 19: how much each reporter's report counts (ADR 0078), from `reporter_standing`.
     * Same weighting as Radar reports; the caller passes only ids (never post text).
     * @param {readonly string[]} ids
     * @returns {Promise<Map<string, number>>}
     */
    reporterWeights: async (ids) => {
      /** @type {Map<string, number>} */
      const out = new Map();
      for (const id of new Set(ids)) {
        const standing = await deps.read((/** @type {any} */ stores) => stores.cases.standing(id));
        out.set(
          id,
          reporterWeight({ wrongfulReports: standing?.wrongfulReports ?? 0, eligible: true }),
        );
      }
      return out;
    },
    exportFor: makeSafetyExport(deps),
    /**
     * `radar.anomaly.v1` (Phase 18, ADR 0071): repeated implausible positions restrict Radar for
     * the user automatically; the restriction waits in the admin review queue. Idempotent: a user
     * who is already restricted is left alone.
     * @param {{ userId: string, count: number }} payload
     */
    onRadarAnomaly: async ({ userId, count }) => {
      await restrictions.autoRestrict({
        userId,
        feature: 'radar',
        trigger: 'anomaly',
        reason: 'Repeated implausible positions on Radar.',
        anomalyCount: count,
      });
    },
    /**
     * `search.anomaly.v1` (Phase 21, ADR 0092): the third flag in a week restricts Search for the
     * person automatically (queued for review, the generic FEATURE_RESTRICTED message). Fewer
     * flags only reach the admin queue. Idempotent. Nothing about the query is in the payload.
     * @param {{ userId: string, recentAnomalies: number }} payload
     */
    onSearchAnomaly: async ({ userId, recentAnomalies }) => {
      if (recentAnomalies < /** @type {any} */ (deps).searchRestrictCount) return;
      await restrictions.autoRestrict({
        userId,
        feature: 'search',
        trigger: 'anomaly',
        reason: 'Repeated Search patterns that look like tracking someone.',
        anomalyCount: recentAnomalies,
      });
    },
    /**
     * `user.deleted.v1`: erases the user's blocks, ID-card reviews and images, and offence
     * counts. Reports stay as moderation records (1 year after close); an active ban stays so
     * the account cannot come back.
     * @param {{ userId: string }} payload
     * @param {{ tx: import('postgres').TransactionSql }} context
     */
    eraseUser: async ({ userId }, { tx }) => {
      const { others, imageKeys, faceIds } = await deps.storesFor(tx).erasure.eraseUser(userId);
      await /** @type {any} */ (deps).media.privateObjects.remove(imageKeys);
      await path2Flow.deleteFaces(faceIds ?? []);
      for (const other of others) await deps.blockCache.forget(userId, other).catch(() => {});
    },
  };
}

/**
 * Adds the feature-restriction calls to the admin API and its expiry to the nightly retention
 * (Phase 18, ADR 0069).
 * @template {{ admin: any, retention: () => Promise<any> }} M
 * @param {M} moderation @param {ReturnType<typeof makeRestrictions>} restrictions @param {any} deps
 * @returns {M}
 */
function withRestrictions(moderation, restrictions, deps) {
  return {
    ...moderation,
    admin: {
      ...moderation.admin,
      listRestrictions: restrictions.list,
      getRestriction: restrictions.get,
      createRestriction: restrictions.create,
      liftRestriction: restrictions.lift,
      keepRestriction: restrictions.keep,
    },
    retention: async () => {
      const base = await moderation.retention();
      const liftedRestrictions = await restrictions.liftExpired();
      const purged = await deps.uow.run((/** @type {any} */ { stores }) =>
        stores.restrictions.purgeFinished(new Date(deps.clock.now().getTime() - 30 * 86_400_000)),
      );
      return { ...base, liftedRestrictions, restrictions: purged };
    },
  };
}

/**
 * Adds the Path 2 image view to the admin calls (Phase 15A).
 * @template {{ admin: object }} M
 * @param {M} moderation @param {ReturnType<typeof makePath2>} path2Flow
 * @returns {M}
 */
function withImages(moderation, path2Flow) {
  return {
    ...moderation,
    admin: {
      ...moderation.admin,
      verificationImage: path2Flow.verificationImage,
      // Phase 30 (owner fix 1): failed face templates, and a staff retry.
      listFaceTemplateFailures: path2Flow.listFailedTemplates,
      retryFaceTemplate: path2Flow.retryFailedTemplate,
    },
  };
}

/**
 * Adds the Phase 15A cases calls (appeals, chat flags, verification requests) to the admin API.
 * @template {{ admin: any }} M
 * @param {M} moderation @param {ReturnType<typeof makeCases>} cases
 * @returns {M}
 */
function withCases(moderation, cases) {
  const { liftBan } = moderation.admin;
  return {
    ...moderation,
    admin: {
      ...moderation.admin,
      listAppeals: cases.listAppeals,
      decideAppeal: (
        /** @type {string} */ id,
        /** @type {any} */ input,
        /** @type {string} */ actorId,
        /** @type {any} */ trail,
      ) => cases.decideAppeal(id, input, actorId, trail, liftBan),
      listChatFlags: cases.listChatFlags,
      decideChatFlag: cases.decideChatFlag,
      chatRulePrecision: cases.chatRulePrecision,
      listVerificationRequests: cases.listVerificationRequests,
      requestImage: cases.requestImage,
      decideRequest: cases.decideRequest,
    },
  };
}

/**
 * Adds the grievance queue to the admin API (Phase 15A, ADR 0037).
 * @template {{ admin: any }} M
 * @param {M} moderation @param {ReturnType<typeof makeGrievances>} grievances
 * @returns {M}
 */
function withGrievances(moderation, grievances) {
  return {
    ...moderation,
    admin: {
      ...moderation.admin,
      listGrievances: grievances.listGrievances,
      resolveGrievance: grievances.resolveGrievance,
    },
  };
}

/**
 * Adds the content-report queue to the admin API (Phase 15B, ADR 0041).
 * @template {{ admin: any }} M
 * @param {M} moderation @param {ReturnType<typeof makeContentReports>} content
 * @returns {M}
 */
function withContentReports(moderation, content) {
  return {
    ...moderation,
    admin: {
      ...moderation.admin,
      listContentReports: content.listContentReports,
      actOnContentReport: content.actOnContentReport,
    },
  };
}
