// @ts-check
import { z } from 'zod';
import { Timestamp, Uuidv7 } from '../common/ids.js';

/** Job classes, one BullMQ queue each. Event consumers use `evt.<module>` queues instead. */
export const QueueClass = z.enum(['fast', 'bulk', 'media', 'external']);

/**
 * @typedef {object} JobDefinition
 * @property {string} name  `<module>.<job>`.
 * @property {'fast' | 'bulk' | 'media' | 'external'} queue
 * @property {string} description
 * @property {z.ZodObject} payload
 */

/**
 * @param {JobDefinition} job
 * @returns {Readonly<JobDefinition>}
 */
function defineJob(job) {
  if (!/^[a-z]+\.[a-zA-Z]+$/.test(job.name))
    throw new Error(`job name must be module.job: ${job.name}`);
  QueueClass.parse(job.queue);
  return Object.freeze(job);
}

/** Every v1 job. Payloads hold ids, never personal data or message bodies. */
export const JOBS = Object.freeze(
  Object.fromEntries(
    [
      defineJob({
        name: 'discovery.buildDeck',
        queue: 'fast',
        description: 'Build the top-50 deck for one user (jobId `deck:{userId}` deduplicates).',
        payload: z.strictObject({
          userId: Uuidv7,
          reason: z.enum(['initial', 'refill', 'eligibility_changed']),
        }),
      }),
      defineJob({
        name: 'matching.writePasses',
        queue: 'bulk',
        description: 'Insert a batch of passes in one statement.',
        payload: z.strictObject({
          passes: z
            .array(z.strictObject({ swiperId: Uuidv7, targetId: Uuidv7, swipedAt: Timestamp }))
            .min(1)
            .max(500),
        }),
      }),
      defineJob({
        name: 'chat.gamesSweep',
        queue: 'bulk',
        description:
          'Phase 22, every 5 minutes: lapse unanswered game invites and end idle games (hidden state purged).',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'chat.gameNudges',
        queue: 'bulk',
        description:
          'Phase 22, hourly, behind `chat.games.nudges`: at most one game suggestion card per quiet conversation per week.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'chat.retentionTick',
        queue: 'bulk',
        description: 'Nightly: delete messages of conversations closed more than 30 days ago.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'matching.flushPasses',
        queue: 'bulk',
        description:
          'Every 5 s (or at 500 buffered): move buffered passes into writePasses batches.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'matching.retentionTick',
        queue: 'bulk',
        description: 'Nightly: queue one purgePasses job per swipes partition.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'matching.purgePasses',
        queue: 'bulk',
        description:
          'Delete passes older than the cutoff in one partition, 5,000 rows per batch. Radar ' +
          'passes use their own, longer cutoff (Phase 29, 180 days); without it they are kept.',
        payload: z.strictObject({
          partition: z.int().min(0).max(15),
          olderThan: Timestamp,
          radarOlderThan: Timestamp.optional(),
        }),
      }),
      defineJob({
        name: 'media.processImage',
        queue: 'media',
        description: 'Validate, strip EXIF, resize to WebP variants and moderate one upload.',
        payload: z.strictObject({ uploadId: Uuidv7, userId: Uuidv7 }),
      }),
      defineJob({
        name: 'media.retentionTick',
        queue: 'media',
        description:
          'Nightly: delete upload rows of rejected or never-confirmed uploads older than 7 days.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'notifications.sendPush',
        queue: 'external',
        description: 'Send one push through the push provider and log the delivery.',
        payload: z.strictObject({
          deliveryId: Uuidv7,
          userId: Uuidv7,
          template: z.enum([
            'match.new',
            // Phase 18: a match that began with a Radar wave (no location wording).
            'match.radar',
            'message.new',
            'likes.digest',
            'security.new_sign_in',
            'graduation.reminder',
            'safety.warning',
            'verification.request',
            // Phase 15B
            'club.access_decided',
            'club.grant_expiring',
            'club.post_moderated',
            // Phase 26: handover outcomes, and new posts of clubs whose bell is on.
            'club.handover_decided',
            'club.new_post',
            // Phase 20: a private profile lost its cover photo and is hidden.
            'profile.cover_missing',
            // Phase 29 (ADR 0136): "Someone liked you on Vouch" (no name, place or distance).
            'radar.like',
            // Phase 34 (Free now): "Someone waved at you on Vouch" / "...waved back at you".
            'free_now.wave',
            'match.free_now',
          ]),
          params: z.record(z.string().regex(/^[a-zA-Z]+$/), z.string().max(200)),
        }),
      }),
      defineJob({
        name: 'notifications.likesDigest',
        queue: 'bulk',
        description: 'Daily: one likes.digest push to each user with unanswered likes.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'notifications.retentionTick',
        queue: 'bulk',
        description: 'Nightly: delete delivery log rows older than 90 days.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'safety.retentionTick',
        queue: 'bulk',
        description:
          'Nightly: purge report evidence 1 year after close, lifted or expired bans, ' +
          'ID images 30 days after the decision; lift expired bans.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'admin.retentionTick',
        queue: 'bulk',
        description: 'Nightly: delete audit log entries older than 2 years.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'platform.consistencyCheck',
        queue: 'bulk',
        description: 'Nightly: count cross-module invariant violations (metrics and alerts).',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'safety.slaTick',
        queue: 'bulk',
        description:
          'Every 5 minutes (Phase 15A, ADR 0033): SLA alerts for priority cases, a retry of ' +
          'any automatic disable that failed, and expiry of verification requests.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'safety.faceTemplateTick',
        queue: 'bulk',
        description:
          'Every minute (Phase 30, ADR 0140): save the face templates of automatically approved ' +
          'face sign-ups that are due a retry (the account activates once saved), and publish ' +
          'the pending and failed counts (alert).',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'identity.graduationTick',
        queue: 'bulk',
        description:
          'Daily (Phase 15A, ADR 0038): move college-email accounts to due_soon or lapsed ' +
          'and emit user.graduation_changed.v1.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'media.reviewAlert',
        queue: 'bulk',
        description: 'Hourly: alert when a photo has been in review for more than 48 hours.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'notifications.checkReceipts',
        queue: 'external',
        description: 'Check push receipts and remove invalid tokens.',
        payload: z.strictObject({
          ticketIds: z.array(z.string().min(1).max(100)).min(1).max(1000),
        }),
      }),
      // Phase 16 (ADRs 0054, 0056)
      defineJob({
        name: 'discovery.interactionsMaintenance',
        queue: 'bulk',
        description:
          'Daily: create the monthly interaction partitions ahead, copy rows of users under a ' +
          'legal hold out of partitions about to be dropped, drop partitions older than ' +
          'INTERACTIONS_RETENTION_DAYS, delete impressions older than ' +
          'INTERACTIONS_IMPRESSION_RETENTION_DAYS in batches, and release held rows once the ' +
          'hold has ended.',
        payload: z.strictObject({}),
      }),
      // Phase 17, Stage 2 (ADR 0060)
      defineJob({
        name: 'discovery.tasteSnapshot',
        queue: 'bulk',
        description:
          'Every 5 minutes: copy changed taste counters from Redis to Postgres, write each ' +
          "student's compact taste summary, and rebuild the 'personalising off' set.",
        payload: z.strictObject({}),
      }),
      // Phase 17, Stage 4 (ADR 0062)
      defineJob({
        name: 'discovery.metricsDaily',
        queue: 'bulk',
        description:
          'Daily: recompute the trailing-week recommendation metrics per variant for yesterday ' +
          'and the day before, and delete reporter marks older than 90 days.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'discovery.fairnessMonthly',
        queue: 'bulk',
        description:
          'Monthly (the 2nd): the fairness report for the month before: exposure and like ' +
          'distribution, new-profile exposure and gender in aggregate. Never religion, caste, ' +
          'language, home state or diet.',
        payload: z.strictObject({}),
      }),
      // Phase 18 (ADR 0065)
      defineJob({
        name: 'radar.sweep',
        queue: 'fast',
        description:
          'Every minute: remove Radar members whose session has ended from the live position ' +
          'sets (cost follows the number of expired members, not the number of members).',
        payload: z.strictObject({}),
      }),
      // Phase 19 (ADRs 0073, 0076)
      defineJob({
        name: 'gossip.moderate',
        queue: 'external',
        description:
          'Layer 2 of Gossip moderation for one post: the text-moderation provider, then the ' +
          'decision (live, held or blocked). Retried; after the last try the post is held.',
        payload: z.strictObject({ postId: Uuidv7 }),
      }),
      defineJob({
        name: 'gossip.rescan',
        queue: 'bulk',
        description:
          'After a blocklist or nickname change: re-check live and pending posts against the ' +
          'new version and hide the ones that now break a rule (pending review).',
        payload: z.strictObject({ version: z.int().min(0) }),
      }),
      defineJob({
        name: 'gossip.tick',
        queue: 'bulk',
        description:
          'Every 10 minutes: expire live posts past their end and hold posts whose checks never ' +
          'finished (fail closed). Publishes the Gossip queue gauges.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'gossip.nightly',
        queue: 'bulk',
        description:
          'Daily: purge deleted and expired posts and old blocked texts (never under a legal ' +
          'hold), and check every nickname against real names at each college.',
        payload: z.strictObject({}),
      }),
      // Phase 21 (ADR 0092)
      defineJob({
        name: 'search.purgeActivity',
        queue: 'bulk',
        description:
          'Daily: delete search activity rows (keyed hashes and target ids, never a query) older ' +
          'than SEARCH_LOG_RETENTION_DAYS, and old reviewed anomalies.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'search.tick',
        queue: 'bulk',
        description:
          'Every 10 minutes: publish the Search gauges (open anomalies, people by who can find ' +
          'them).',
        payload: z.strictObject({}),
      }),
      // Phase 20 (ADR 0082)
      defineJob({
        name: 'profiles.photoVisibility',
        queue: 'bulk',
        description:
          'Moves one person’s photos between public and private storage to match their profile ' +
          'mode: copy to a new key, update the row, delete the old object, purge the CDN. ' +
          'Idempotent; retried with backoff; a dead letter raises an alert.',
        payload: z.strictObject({ userId: Uuidv7 }),
      }),
      defineJob({
        name: 'profiles.privacyTick',
        queue: 'bulk',
        description:
          'Every 5 minutes: pick up photos whose move is still pending (a safety net for lost ' +
          'jobs) and publish the move-lag gauges.',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'profiles.privacyNightly',
        queue: 'bulk',
        description:
          'Daily: check that no hidden photo of a private profile is stored under the public ' +
          'prefix, and that profiles whose cover is gone are hidden. Raises an alert if not.',
        payload: z.strictObject({}),
      }),
      // Phase 15B (ADRs 0043–0045)
      defineJob({
        name: 'clubs.tick',
        queue: 'bulk',
        description:
          'Daily: end expired club grants and send renewal reminders; delete proofs and ' +
          'coordinator details after CLUB_PROOF_RETENTION_DAYS; purge deleted posts after ' +
          'LEGAL_RETENTION_DAYS (unless a legal hold applies).',
        payload: z.strictObject({}),
      }),
      defineJob({
        name: 'identity.retention',
        queue: 'bulk',
        description: 'Purge expired or revoked sessions, revoked devices and erased accounts.',
        payload: z.strictObject({
          task: z.enum(['sessions', 'devices', 'deletedUsers']),
          olderThan: Timestamp,
        }),
      }),
      defineJob({
        name: 'platform.retention',
        queue: 'bulk',
        description: 'Run one nightly retention task (see docs/data-model.md, Retention).',
        payload: z.strictObject({
          task: z.enum([
            'outbox',
            'inbox',
            'sessions',
            'devices',
            'uploads',
            'deliveries',
            'messages',
            'reports',
            'bans',
            'auditLog',
            'verificationImages',
            'deletionTasks',
            'deletedUsers',
          ]),
          olderThan: Timestamp,
        }),
      }),
    ].map((job) => [job.name, job]),
  ),
);
