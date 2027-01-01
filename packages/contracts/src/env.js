// @ts-check
import { z } from 'zod';

/**
 * Environment variables for every role and phase. `platform/config.js` (Phase 4) parses
 * `process.env` with this schema and refuses to boot on an error. Secrets have no defaults;
 * development-only adapters are rejected in production.
 */

const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

/**
 * Is version `a` at least `b` (both `x.y.z`)? @param {string} a @param {string} b
 * @returns {boolean}
 */
const versionAtLeast = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa.at(i) ?? 0) - (pb.at(i) ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return true;
};

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });
const secret = z.string().min(32).describe('Random secret, at least 32 characters.');

export const EnvSchema = z
  .object({
    // Process
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DEPLOY_ENV: z.enum(['local', 'staging', 'production']).default('local'),
    ROLE: z.enum(['api', 'ws', 'serve', 'worker', 'all']).default('all'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    APP_MIN_SUPPORTED_VERSION: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .default('0.0.0'),
    APP_LATEST_VERSION: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .default('0.0.0'),
    PRIVACY_NOTICE_VERSION: z.string().min(1).max(40).default('2026-12-draft-5'),
    METRICS_PORT: z.coerce
      .number()
      .int()
      .min(1)
      .max(65535)
      .default(9464)
      .describe('Internal port for /metrics; never the public port.'),
    SHUTDOWN_DRAIN_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(29000)
      .default(25000)
      .describe('Graceful drain on SIGTERM; finishes before the host 30 s kill.'),

    // Identity rate limits. Campuses share one public IP, so per-IP limits are high
    // (ADR 0011); per-email and per-device limits do the fine-grained work.
    RATE_LIMIT_OTP_EMAIL_15M: z.coerce.number().int().min(1).default(3),
    RATE_LIMIT_OTP_EMAIL_DAY: z.coerce.number().int().min(1).default(10),
    RATE_LIMIT_OTP_IP_HOUR: z.coerce.number().int().min(1).default(300),
    RATE_LIMIT_OTP_DEVICE_HOUR: z.coerce.number().int().min(1).default(5),
    RATE_LIMIT_VERIFY_IP_15M: z.coerce.number().int().min(1).default(300),
    RATE_LIMIT_REFRESH_SESSION_HOUR: z.coerce.number().int().min(1).default(60),
    REFRESH_REUSE_GRACE_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(300)
      .default(30)
      .describe(
        'A rotated refresh token retried this soon gets a fresh pair (ADR 0011); 0 disables.',
      ),

    // Postgres (one login per module role is configured in Phase 15)
    DATABASE_URL: postgresUrl,
    DATABASE_REPLICA_URL: postgresUrl.optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DATABASE_PREPARE: z.stringbool().default(true).describe('false behind a transaction pooler.'),
    DATABASE_IDLE_IN_TX_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(600_000)
      .default(30_000)
      .describe(
        'Phase 27: Postgres ends a module transaction that sits idle (no statement running) this ' +
          'long, releasing its locks and connection. See docs/ops/database.md.',
      ),

    // Redis
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    // Phase 27 (docs/ops/redis.md, ADR 0129): optional separate Redis instances per use. Each
    // defaults to REDIS_URL, so one instance keeps working exactly as before.
    REDIS_QUEUE_URL: z
      .url({ protocol: /^rediss?$/ })
      .optional()
      .describe('BullMQ queues and the outbox relay. Needs noeviction. Default REDIS_URL.'),
    REDIS_CACHE_URL: z
      .url({ protocol: /^rediss?$/ })
      .optional()
      .describe(
        'Caches, flags, rate limits, idempotency, decks, Radar live state. Default REDIS_URL.',
      ),
    REDIS_SOCKET_URL: z
      .url({ protocol: /^rediss?$/ })
      .optional()
      .describe('Socket.IO adapter pub/sub and server-side socket emits. Default REDIS_URL.'),

    // Identity and HTTP
    EMAIL_HMAC_SECRET: secret,
    JWT_SIGNING_KEYS: z
      .string()
      .min(1)
      .describe('JSON array of Ed25519 JWKs with kid; finalised in Phase 5.'),
    JWT_ACTIVE_KID: z.string().min(1),
    COOKIE_SECRET: secret,
    CORS_ORIGINS: csv.pipe(z.array(z.url())).default([]),
    TRUSTED_PROXIES: csv
      .pipe(z.array(z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()])))
      .default([])
      .describe(
        'Proxies whose forwarded client IP is believed (ADR 0015). Empty: the socket address.',
      ),
    RATE_LIMIT_USER_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .default(300)
      .describe('Global limit per signed-in user, per minute.'),
    SOCKET_REFRESH_GRACE_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(600)
      .default(60)
      .describe('A socket whose token expired gets this long to send auth.refresh.'),
    RATE_LIMIT_MESSAGES_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .default(60)
      .describe('Chat messages per user per minute (fails open).'),
    // Phase 22, chat games (ADRs 0095 to 0102). Every number is tunable; both flags default off.
    CHAT_GAMES_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `chat.games.v1` flag when none is stored. Production: false.'),
    CHAT_GAMES_NUDGES_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `chat.games.nudges` flag when none is stored. Production: false.',
      ),
    CHAT_GAMES_INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    CHAT_GAMES_INVITES_PER_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(6)
      .describe('Game invites per conversation per day (both people together).'),
    CHAT_GAMES_IDLE_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(720)
      .default(72)
      .describe('An active game nobody touched for this long ends quietly.'),
    CHAT_GAMES_INACTIVE_DAYS: z.coerce.number().int().min(1).max(60).default(5),
    CHAT_GAMES_NUDGES_PER_USER_PER_DAY: z.coerce.number().int().min(1).max(10).default(2),
    CHAT_GAMES_ACTIONS_PER_MINUTE: z.coerce.number().int().min(1).max(300).default(60),
    CHAT_MAX_LINKS_PER_MESSAGE: z.coerce.number().int().min(0).max(10).default(2),
    CHAT_LINKS_AFTER_MESSAGES: z.coerce
      .number()
      .int()
      .min(0)
      .max(50)
      .default(3)
      .describe('No links in a sender’s first N messages of a conversation.'),
    RATE_LIMIT_IP_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .default(1000)
      .describe('Global limit per client IP for unauthenticated or rejected requests, per minute.'),
    ADMIN_IP_ALLOWLIST: csv.optional(),
    // Overload protection (Phase 14): shed new requests and sockets under pressure.
    PRESSURE_MAX_EVENT_LOOP_DELAY_MS: z.coerce
      .number()
      .int()
      .min(10)
      .default(250)
      .describe('Mean event-loop delay over 1 s above which new requests get 503.'),
    PRESSURE_MAX_HEAP_RATIO: z.coerce
      .number()
      .min(0.1)
      .max(1)
      .default(0.85)
      .describe('Share of the V8 heap limit in use above which new requests get 503.'),
    PRESSURE_MAX_IN_FLIGHT: z.coerce
      .number()
      .int()
      .min(1)
      .default(128)
      .describe(
        'HTTP requests in progress above which new ones get 503: past it, requests only queue ' +
          'for database connections and time out (Phase 14 load test).',
      ),

    // Admin accounts (Phase 10, ADR 0018)
    ADMIN_TOTP_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional()
      .describe('Base64 32-byte key encrypting admin TOTP secrets (AES-256-GCM).'),
    ADMIN_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(240).default(60),

    // Notifications and moderation (Phase 10)
    PUSH_MESSAGE_BATCH_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(30)
      .describe('At most one message push per conversation in this window.'),
    ADMIN_ALERT_EMAIL: z.email().optional().describe('Where new-report alerts are emailed.'),
    REPORT_AUTOHIDE_REPORTERS: z.coerce.number().int().min(1).max(100).default(3),
    REPORT_AUTOHIDE_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    REPORTS_PER_DAY: z.coerce.number().int().min(1).max(1000).default(20),
    PHOTO_REJECTIONS_FOR_REVIEW: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(3)
      .describe('Rejected photos (30 days) that open a system report.'),
    ID_CARD_FALLBACK: z
      .stringbool()
      .default(true)
      .describe('Allow sign-up with any email plus a reviewed student ID and selfie.'),

    // Object storage (Cloudflare R2; SeaweedFS locally, ADR 0012)
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1),
    R2_SECRET_ACCESS_KEY: z.string().min(1),
    R2_BUCKET: z.string().min(1),
    R2_PRIVATE_BUCKET: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Upload fix (ADR 0146): a private bucket (no public access) for every verification/ object: reference photos, face frames and ID images, encrypted. Same endpoint and keys as R2_BUCKET. Required for face sign-up in production.',
      ),
    R2_ENDPOINT: z
      .url()
      .optional()
      .describe(
        'S3 endpoint other than Cloudflare R2: SeaweedFS in development, or an https S3-compatible store (for example Supabase Storage) in production.',
      ),
    R2_REGION: z
      .string()
      .min(1)
      .default('auto')
      .describe(
        'S3 signing region: auto for R2, the project region (for example ap-south-1) for others.',
      ),
    CDN_BASE_URL: z.url().describe('Public base URL for photo variants; keys are appended.'),
    IMAGE_WORKER_CONCURRENCY: z.coerce
      .number()
      .int()
      .min(1)
      .max(16)
      .default(1)
      .describe('Images processed at once per worker; 1 fits a 512 MB instance.'),

    // Photos and uploads (ADR 0012)
    PHOTOS_MAX: z.coerce.number().int().min(2).max(6).default(6),
    UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(10_485_760).default(10_485_760),
    UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
    IMAGE_WEBP_QUALITY: z.coerce.number().int().min(1).max(100).default(80),
    IMAGE_MAX_PIXELS: z.coerce
      .number()
      .int()
      .min(1_000_000)
      .max(100_000_000)
      .default(50_000_000)
      .describe('Larger images are rejected before decoding (decompression bombs).'),

    // Third-party providers (development adapters by default)
    EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
    EMAIL_FROM: z.email().optional(),
    RESEND_API_KEY: z.string().min(1).optional(),
    CAPTCHA_PROVIDER: z.enum(['dev', 'turnstile']).default('dev'),
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
    PUSH_PROVIDER: z.enum(['log', 'expo']).default('log'),
    EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
    MODERATION_PROVIDER: z
      .string()
      .regex(/^[a-z0-9_-]+$/)
      .default('dev')
      .describe(
        "'rekognition' (Phase 7, ADR 0013); 'manual' sends every photo to human review (production " +
          "before Rekognition is set up); 'dev' approves everything (development only).",
      ),
    MODERATION_API_KEY: z
      .string()
      .min(1)
      .optional()
      .describe('For rekognition: the AWS secret access key.'),

    // Photo moderation (ADR 0013). Confidence values are percentages.
    MODERATION_AWS_ACCESS_KEY_ID: z.string().min(1).optional(),
    MODERATION_AWS_REGION: z
      .string()
      .regex(/^[a-z]{2}-[a-z]{4,10}-[0-9]$/)
      .default('ap-south-1'),
    MODERATION_ENDPOINT: z.url().optional().describe('Test-only endpoint override.'),
    MODERATION_REJECT_CONFIDENCE: z.coerce.number().min(1).max(100).default(80),
    MODERATION_REVIEW_CONFIDENCE: z.coerce.number().min(1).max(100).default(50),
    MODERATION_FACE_AGE_CHECK: z.stringbool().default(true),
    MODERATION_MINOR_AGE: z.coerce
      .number()
      .int()
      .min(13)
      .max(25)
      .default(18)
      .describe('Review a photo when a face’s estimated AgeRange.High is below this.'),

    // Discovery ranking (ADR 0014). Weights are relative and need not sum to 1.
    DISCOVERY_WEIGHT_BASE: z.coerce.number().min(0).max(10).default(0.25),
    DISCOVERY_WEIGHT_RECENCY: z.coerce.number().min(0).max(10).default(0.35),
    DISCOVERY_WEIGHT_COMPLETENESS: z.coerce.number().min(0).max(10).default(0.15),
    DISCOVERY_WEIGHT_NEW_USER: z.coerce.number().min(0).max(10).default(0.25),
    // Phase 17 (ADR 0059): the profile scorers' weights, next to the Phase 7 ones.
    DISCOVERY_WEIGHT_INTENT: z.coerce.number().min(0).max(10).default(0.2),
    DISCOVERY_WEIGHT_INTERESTS: z.coerce.number().min(0).max(10).default(0.2),
    DISCOVERY_WEIGHT_LIFESTYLE: z.coerce.number().min(0).max(10).default(0.1),
    DISCOVERY_WEIGHT_LANGUAGE: z.coerce.number().min(0).max(10).default(0.05),
    DISCOVERY_WEIGHT_STYLE: z.coerce.number().min(0).max(10).default(0.1),
    RECS_CONGESTION_PENDING: z.coerce
      .number()
      .int()
      .min(1)
      .max(10_000)
      .default(30)
      .describe(
        'A person with more unanswered incoming likes than this is shown less (counts only).',
      ),
    RECS_EXPLORATION_RATE: z.coerce
      .number()
      .min(0)
      .max(0.5)
      .default(0.2)
      .describe(
        'Share of deck slots (every 1/rate-th) given to a good-enough candidate from outside the top ranks.',
      ),
    // Phase 17, Stage 2 (ADR 0060): learning from swipes.
    RECS_SELECTIVITY_THRESHOLD: z.coerce
      .number()
      .min(0.5)
      .max(0.99)
      .default(0.8)
      .describe(
        'A student whose like rate over their last 100 swipes is above this has their likes counted proportionally less.',
      ),
    RECS_MIN_SWIPES: z.coerce
      .number()
      .int()
      .min(1)
      .max(10_000)
      .default(30)
      .describe(
        'Both people need this many swipes before learned relevance replaces profile scores.',
      ),
    RECS_TASTE_SNAPSHOT_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(5)
      .describe('How often changed taste counters are copied from Redis to Postgres.'),
    RECS_TASTE_TTL_DAYS: z.coerce
      .number()
      .int()
      .min(7)
      .max(365)
      .default(60)
      .describe('Inactive taste counters leave Redis after this long and reload on demand.'),
    DISCOVERY_WEIGHT_RELEVANCE: z.coerce
      .number()
      .min(0)
      .max(10)
      .default(0.65)
      .describe('Weight of learned relevance, which replaces the profile scorers when it applies.'),
    // Phase 17, Stage 3 (ADR 0061): "people like you also liked". The trainer reads the same
    // names, so the two never disagree about what makes a model usable.
    RECS_R5_WINDOW_DAYS: z.coerce
      .number()
      .int()
      .min(7)
      .max(365)
      .default(90)
      .describe('Days of likes, matches and conversations the nightly trainer learns from.'),
    RECS_R5_MIN_USERS: z.coerce
      .number()
      .int()
      .min(1)
      .default(3000)
      .describe('Active students a model needs behind it before it can be used.'),
    RECS_R5_MIN_SWIPES: z.coerce
      .number()
      .int()
      .min(1)
      .default(200_000)
      .describe('Swipes a model needs behind it before it can be used.'),
    RECS_R5_MIN_LIFT: z.coerce
      .number()
      .min(0)
      .max(10)
      .default(0.05)
      .describe('How much better than R4 (NDCG@10, offline) a model must be to be used.'),
    RECS_R5_MAX_MODEL_AGE_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(8)
      .describe(
        'A model older than this is not used (the trainer failed): collaborative filtering switches itself off.',
      ),
    DISCOVERY_WEIGHT_CF: z.coerce
      .number()
      .min(0)
      .max(10)
      .default(0.3)
      .describe('Weight of the collaborative-filtering score, added to the others.'),
    DISCOVERY_RECENCY_HALF_LIFE_HOURS: z.coerce.number().min(1).max(720).default(72),
    DISCOVERY_NEW_USER_DAYS: z.coerce.number().int().min(1).max(60).default(7),
    DISCOVERY_EXPOSURE_CAP: z.coerce.number().int().min(1).max(100_000).default(300),
    DISCOVERY_MAX_NEW_USERS_TOP10: z.coerce.number().int().min(0).max(10).default(3),

    // Phase 15A — Trust & Verification. Secrets are typed into Render / .env only, never
    // committed. Each says where it comes from (docs/phases/PHASE-15A.md section 5).
    WEB_APP_URL: z
      .url()
      .optional()
      .describe('Public origin of the web app, for links in emails. Required in production.'),
    SESSIONS_MAX: z.coerce
      .number()
      .int()
      .min(1)
      .max(10)
      .default(1)
      .describe('Live sign-ins per account across web and mobile (ADR 0031). 1: one at a time.'),
    QUIET_AFTER_MINUTES: z.coerce
      .number()
      .int()
      .min(0)
      .max(120)
      .default(10)
      .describe(
        'Phase 33: minutes without any app use after which background work nobody waits for ' +
          '(statistics jobs, the database-pressure probe) is skipped. Messages, safety work and ' +
          'events never wait. 0 switches this off.',
      ),
    SESSION_REVOCATION_CACHE_SECONDS: z.coerce
      .number()
      .int()
      .min(5)
      .max(900)
      .default(60)
      .describe(
        'How long a "session is live" answer is cached in Redis (revocations are instant).',
      ),
    PII_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional()
      .describe(
        'Base64 32-byte AES-256-GCM key for contact data and verification images (ADR 0030). ' +
          'Generate with scripts/gen-secrets.js; back it up in a password manager. Required in production.',
      ),
    PII_KEY_ID: z
      .string()
      .regex(/^[a-z0-9]{1,8}$/)
      .default('k1')
      .describe('Id stored with every ciphertext; change it when rotating PII_ENCRYPTION_KEY.'),
    PII_RETIRED_KEYS: csv
      .pipe(z.array(z.string().regex(/^[a-z0-9]{1,8}:[A-Za-z0-9+/]{43}=$/)))
      .default([])
      .describe('Retired keys still able to decrypt, as `id:base64key` (rotation; ADR 0030).'),
    PHONE_HMAC_SECRET: secret
      .optional()
      .describe('HMAC secret for phone uniqueness (gen-secrets.js). Required in production.'),
    LOGIN_ALERTS: z.stringbool().default(true).describe('Email and push on a new-device sign-in.'),
    SECURITY_LINK_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(24),

    // SMS (Path 2 phone OTP; ADR 0039). MSG91 + TRAI DLT ids from the owner's MSG91 dashboard.
    SMS_PROVIDER: z
      .enum(['dev', 'msg91', 'off'])
      .default('dev')
      .describe(
        "'msg91' sends phone codes; 'off' (production before MSG91 is set up) refuses them, and " +
          'then ID_CARD_FALLBACK must be false. `dev` logs them (development only).',
      ),
    MSG91_AUTH_KEY: z.string().min(1).optional().describe('MSG91 dashboard → API keys. Secret.'),
    MSG91_TEMPLATE_ID: z.string().min(1).optional().describe('MSG91 OTP template id (DLT-linked).'),
    DLT_ENTITY_ID: z.string().min(1).optional().describe('TRAI DLT Principal Entity id.'),
    SMS_SENDER_ID: z
      .string()
      .regex(/^[A-Z]{6}$/)
      .optional()
      .describe('DLT header (6 letters).'),
    SMS_ENDPOINT: z.url().optional().describe('Test-only endpoint override.'),
    SMS_DAILY_CAP: z.coerce
      .number()
      .int()
      .min(1)
      .default(2000)
      .describe('Most OTP SMS per UTC day; past it, phone OTPs fail closed and an alert fires.'),
    RATE_LIMIT_PHONE_OTP_HOUR: z.coerce.number().int().min(1).default(3),
    RATE_LIMIT_PHONE_OTP_DAY: z.coerce.number().int().min(1).default(6),

    // Face verification (Path 2 and verification requests; ADR 0032). A separate IAM user from
    // moderation (owner item V1), least privilege, ap-south-1 only.
    FACE_PROVIDER: z
      .enum(['dev', 'rekognition', 'off'])
      .default('dev')
      .describe(
        "'rekognition' runs face checks; 'off' (production before AWS is set up) refuses them, " +
          'and then ID_CARD_FALLBACK must be false. `dev` passes them (development only).',
      ),
    FACE_AWS_ACCESS_KEY_ID: z.string().min(1).optional().describe('IAM user vouch-face (V1).'),
    FACE_AWS_SECRET_ACCESS_KEY: z
      .string()
      .min(1)
      .optional()
      .describe('IAM user vouch-face. Secret.'),
    FACE_AWS_REGION: z.string().min(1).default('ap-south-1'),
    FACE_COLLECTION_ID: z
      .string()
      .regex(/^[A-Za-z0-9_.-]{1,255}$/)
      .default('vouch-faces'),
    FACE_LIVENESS_CLIENT_ROLE_ARN: z
      .string()
      .regex(/^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]+$/)
      .optional()
      .describe('Role allowed only rekognition:StartFaceLivenessSession (owner item V2).'),
    FACE_ENDPOINT: z.url().optional().describe('Test-only endpoint override.'),
    FACE_MATCH_SIMILARITY: z.coerce.number().min(50).max(100).default(95),
    FACE_DUPLICATE_SIMILARITY: z.coerce.number().min(50).max(100).default(90),
    LIVENESS_MIN_CONFIDENCE: z.coerce.number().min(50).max(100).default(90),
    FACE_CHECK_ATTEMPTS_PER_DAY: z.coerce.number().int().min(1).max(20).default(3),
    FACE_WEB_FALLBACK_TTL_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
    // Phase 30 (ADRs 0138 to 0143): phone + face sign-up for people without a college email.
    FACE_SIGNUP_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'Default of the auth.face_signup.v1 flag while no flag is stored. Off unless set; ' +
          '.env.example (local development) and the test harness set it to true. ' +
          'Face sign-up is available only when this flag is on AND SMS_PROVIDER and FACE_PROVIDER ' +
          'are not off AND APP_MIN_SUPPORTED_VERSION is at least 1.1.0.',
      ),
    // Phase 31 (ADR 0144): whether a face sign-up starts with a verified phone. While SMS is off
    // (it is paid), the free plan sets it to false: any email + code → details → photo → live
    // check. Turning it back to true (with SMS_PROVIDER on) restores the Phase 30 phone step; no
    // code change is needed either way.
    FACE_SIGNUP_PHONE_REQUIRED: z
      .stringbool()
      .default(true)
      .describe(
        'Whether a new face sign-up must verify a phone by SMS first. Default true (Phase 30). ' +
          'With false, SMS_PROVIDER may be off; the phone sign-up endpoints refuse and no SMS is ' +
          'sent. Checked when the account is created; existing accounts are never affected.',
      ),
    SIGNUP_TICKET_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(60)
      .default(30)
      .describe('How long a verified phone waits for the email step (single-use ticket).'),
    RATE_LIMIT_SIGNUP_PHONE_IP_HOUR: z.coerce.number().int().min(1).default(10),
    RATE_LIMIT_SIGNUP_PHONE_DEVICE_HOUR: z.coerce.number().int().min(1).default(5),
    // Phase 31 (ADR 0144): without the phone step, face sign-ups are limited per device and IP.
    RATE_LIMIT_FACE_SIGNUP_DEVICE_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .default(3)
      .describe('Face sign-ups without a phone, per device per day (fails closed).'),
    RATE_LIMIT_FACE_SIGNUP_IP_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .default(20)
      .describe('Face sign-ups without a phone, per IP per day (fails closed).'),
    FACE_SESSIONS_PER_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe(
        'Face-check sessions a day, including ones that end in a provider error (those do not use ' +
          'up the FACE_CHECK_ATTEMPTS_PER_DAY attempts).',
      ),
    // Phase 33 (Stage 2): the bill guard for automatic photo checks (Rekognition moderation).
    PHOTO_CHECK_DAILY_CAP: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000000)
      .default(1000)
      .describe(
        'Most automatic photo checks per UTC day across the whole service. Above it, photos are ' +
          'not sent to AWS: they wait for a person in the photo review queue (never approved).',
      ),
    // Phase 32 (ADR 0145): the service-wide bill guard for live face checks.
    FACE_DAILY_CAP: z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .default(200)
      .describe(
        'Most live face-check sessions per UTC day across the whole service (sign-up, the phone ' +
          'link and moderator requests). Counted before AWS is called; at the cap no session ' +
          'starts (FACE_CHECKS_PAUSED, fails closed) and the "Face checks paused" alert fires.',
      ),
    FACE_SIGNUP_MIN_AGE_LOW: z.coerce
      .number()
      .int()
      .min(13)
      .max(30)
      .default(18)
      .describe(
        'Face sign-up only (owner fix 3): an account is activated automatically only when the ' +
          'low end of the estimated age range is at least this; otherwise a person reviews it ' +
          '(never refused automatically, the estimate is never shown). Photo moderation is not ' +
          'affected.',
      ),
    PENDING_FRAME_MAX_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(30)
      .default(30)
      .describe('The best liveness frame is deleted at the decision, or after this many days.'),

    // Path 1 graduation re-verification (ADR 0038)
    GRADUATION_DATE: z
      .string()
      .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
      .default('07-01')
      .describe('MM-DD in the graduation year after which a profile needs re-verification.'),
    GRADUATION_REMINDER_DAYS: z.coerce.number().int().min(1).max(120).default(30),
    SIGNUP_REQUIRE_GRAD_YEAR: z
      .stringbool()
      .default(true)
      .describe('New college-email accounts must give a graduation year.'),

    // Safety (ADRs 0033–0035). Timelines follow the IT Amendment Rules 2026 (lawyer to confirm).
    REPORT_INVESTIGATE_REPORTERS: z.coerce.number().int().min(1).max(100).default(5),
    REPORT_INVESTIGATE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    REPORTER_MIN_ACCOUNT_DAYS: z.coerce.number().int().min(0).max(90).default(3),
    REPORT_BURST_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    REPORT_BURST_LINKED: z.coerce.number().int().min(2).max(50).default(3),
    PRIORITY_REVIEW_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    PRIORITY_ALERT_HOURS: csv
      .transform((items) => items.map(Number))
      .pipe(z.array(z.number().int().min(1).max(168)))
      .default([12, 20])
      .describe('Alerts for open priority cases (not NCII; NCII uses NCII_ALERT_HOURS).'),
    NCII_ACTION_HOURS: z.coerce.number().int().min(1).max(48).default(2),
    NCII_ALERT_HOURS: z.coerce.number().int().min(1).max(48).default(1),
    TAKEDOWN_ORDER_HOURS: z.coerce.number().int().min(1).max(72).default(3),
    URGENT_COMPLAINT_HOURS: z.coerce.number().int().min(1).max(168).default(36),
    FALSE_REPORT_WARN_AFTER: z.coerce.number().int().min(1).max(50).default(2),
    FALSE_REPORT_LIMIT_AFTER: z.coerce.number().int().min(1).max(50).default(3),
    REQUEST_VERIFICATION_DAYS: z.coerce.number().int().min(1).max(60).default(10),
    APPEAL_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
    CHAT_SCAN: z
      .stringbool()
      .default(true)
      .describe('Rule-based scan of sent messages (ADR 0034).'),

    // Grievances, takedowns and lawful requests (ADRs 0036–0037)
    CHAT_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(30)
      .max(3650)
      .optional()
      .describe(
        'Phase 27: when set, the nightly chat retention job also deletes messages older than this ' +
          'many days in open conversations (people under a legal hold excepted). Unset keeps ' +
          'them forever. Owner and lawyer decision; see docs/ops/database.md.',
      ),
    GRIEVANCE_ACK_HOURS: z.coerce.number().int().min(1).max(72).default(24),
    GRIEVANCE_RESOLVE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    LAWFUL_EXPORT_APPROVERS: z.coerce.number().int().min(1).max(5).default(2),
    LAWFUL_EXPORT_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(24),
    LEGAL_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3650)
      .default(180)
      .describe('Contact data and verification records kept after deletion (lawyer to set).'),

    // Phase 15B: the club feed (ADRs 0040–0047). No secrets.
    MEDIA_LIMIT_POST_IMAGE: z.coerce.number().int().min(1).max(100).default(24),
    MEDIA_LIMIT_CLUB_LOGO: z.coerce.number().int().min(1).max(10).default(2),
    MEDIA_LIMIT_CLUB_PROOF: z.coerce.number().int().min(1).max(10).default(3),
    // Phase 18, Vouch Radar (ADRs 0064 to 0071). Thresholds are env-tunable; the secrets only
    // live in the environment, never in the database.
    SUPPORT_EMAIL: z
      .email()
      // Phase 32: the operator's address (packages/i18n/src/operator.js; a test keeps them equal).
      .default('tejasannant@gmail.com')
      .describe(
        'The address students are shown when they need to contact us (Phase 18). Served to the ' +
          'web and mobile apps by GET /v1/config. Defaults to the operator address in ' +
          'packages/i18n/src/operator.js.',
      ),
    RADAR_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `radar.v1` flag when none is stored. Production keeps it false ' +
          'until the owner confirms legal review; the runtime flag then turns Radar on.',
      ),
    RADAR_SESSION_MINUTES: z.coerce.number().int().min(5).max(240).default(60),
    RADAR_SESSION_MAX_MINUTES: z.coerce.number().int().min(5).max(240).default(120),
    RADAR_PING_MIN_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3600)
      .default(45)
      .describe(
        'Phase 29: positions closer together than this are ignored (the phone sends about one a minute).',
      ),
    RADAR_PRESENCE_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(900)
      .describe(
        'Phase 29 (ADR 0132): a person leaves Radar this long after their last accepted position.',
      ),
    RADAR_ACTIVE_NOW_SECONDS: z.coerce
      .number()
      .int()
      .min(30)
      .max(1800)
      .default(180)
      .describe('Phase 29: shown as active "now" for this long after the last position.'),
    RADAR_ON_MAX_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(72)
      .default(12)
      .describe('Phase 29 (ADR 0132): Radar switches itself off this long after it was turned on.'),
    RADAR_MAX_ACCURACY_M: z.coerce.number().int().min(10).max(5000).default(200),
    RADAR_CROWD_MIN: z.coerce.number().int().min(1).max(20).default(3),
    RADAR_ZONES_MAX: z.coerce.number().int().min(1).max(20).default(5),
    RADAR_NEARBY_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(12),
    RADAR_WAVES_PER_HOUR: z.coerce.number().int().min(1).max(500).default(20),
    RADAR_WAVES_PER_DAY: z.coerce.number().int().min(1).max(2000).default(30),
    RADAR_MAX_CELLS_PER_HOUR: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(4)
      .describe(
        'Phase 29 (ADR 0134): distinct places a person may SEARCH from per hour (was: send positions from).',
      ),
    RADAR_MAX_CELLS_PER_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .max(240)
      .default(12)
      .describe('Phase 29 (ADR 0134): distinct places a person may search from per 24 hours.'),
    RADAR_MAP_MIN_PEOPLE: z.coerce
      .number()
      .int()
      .min(3)
      .max(50)
      .default(5)
      .describe('Phase 29 (ADR 0135): fewer people than this in an area shows no activity level.'),
    RADAR_MAP_REFRESH_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(300)
      .describe('Phase 29 (ADR 0135): how long a campus map stays the same for everyone.'),
    RADAR_OFFSET_M: z.coerce
      .number()
      .int()
      .min(0)
      .max(500)
      .default(150)
      .describe(
        'Phase 18 (ADR 0071): each person is shown up to this many metres away from their grid cell centre, ' +
          'by a keyed offset that is the same for every viewer and session and changes only when their cell or the ISO week changes.',
      ),
    RADAR_MAX_SPEED_MPS: z.coerce.number().int().min(5).max(200).default(30),
    RADAR_ANOMALY_RESTRICT_COUNT: z.coerce.number().int().min(1).max(50).default(3),
    RADAR_AUTORESTRICT_REPORTS: z.coerce.number().int().min(2).max(50).default(3),
    RADAR_AUTORESTRICT_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    RADAR_ZONE_KEY_ID: z.coerce
      .number()
      .int()
      .min(1)
      .max(255)
      .default(1)
      .describe(
        'Generation of RADAR_ZONE_SECRET; bump it when rotating (zones then need refreshing).',
      ),
    RADAR_ZONE_SECRET: secret
      .optional()
      .describe(
        'HMAC key for private-zone cell hashes (ADR 0068). Dedicated; rotating it makes zones stop matching.',
      ),
    RADAR_ANGLE_SECRET: secret
      .optional()
      .describe('HMAC key for the per-session card angle (ADR 0064). Dedicated.'),
    // Phase 20, private / public profiles (ADRs 0080 to 0086).
    PROFILE_PRIVACY_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `profile.privacy.v1` flag when none is stored. Production keeps it ' +
          'false until the owner completes the profile-privacy launch checklist.',
      ),
    PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(300)
      .describe('How long a signed URL of a privately stored photo works (ADR 0082).'),
    PROFILE_PRIVACY_MOVE_BATCH: z.coerce
      .number()
      .int()
      .min(1)
      .max(200)
      .default(50)
      .describe('Photos the move job relocates per run.'),
    PROFILE_PRIVACY_COVER_RECHECK_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(86_400)
      .default(3600)
      .describe('A cover check that failed is repeated after this long (ADR 0081).'),
    PROFILE_PRIVACY_PROMPT_SNOOZE_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(90)
      .default(7)
      .describe('A dismissed one-time privacy prompt asks again after this many days.'),
    // Phase 24 (ADRs 0113 to 0120). The three flags default to false and stay false in
    // production until the owner completes the checklist in docs/runbooks/discovery-clusters.md.
    DISCOVERY_CLUSTERS_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `discovery.clusters.v1` flag (cluster switching, visiting).'),
    DISCOVERY_COLLEGE_FILTER_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `discovery.college_filter.v1` flag (the Discover filter UI).'),
    ONBOARDING_V2_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `onboarding.v2` flag (new sign-up UI, pending access, hub).'),
    DISCOVERY_CLUSTER_MIN_ACTIVE: z.coerce
      .number()
      .int()
      .min(1)
      .max(100_000)
      .default(30)
      .describe('Active home profiles a cluster needs before others may choose it (D4).'),
    DISCOVERY_CLUSTER_SWITCH_PER_DAY: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(10)
      .describe('Discovery cluster changes allowed per student per 24 hours.'),
    DISCOVERY_REBUILD_DEBOUNCE_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3600)
      .default(30)
      .describe('Delay that coalesces low-priority deck rebuilds after profile edits (ADR 0120).'),
    // Phase 23, Events (ADRs 0103 to 0112). Every number is tunable; none is a secret. The three
    // flags default to false and stay false in production until the owner completes the checklist.
    EVENTS_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `events.v1` flag (low-risk categories).'),
    EVENTS_PRIVATE_VENUES_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `events.private_venues` flag (house and farmhouse parties).'),
    EVENTS_TRIPS_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `events.trips` flag (day and weekend trips).'),
    EVENTS_ADDRESS_REVEAL_HOURS: z.coerce.number().int().min(1).max(48).default(3),
    EVENTS_ADDRESS_AFTER_HOURS: z.coerce.number().int().min(0).max(48).default(6),
    EVENTS_ADDRESS_PURGE_HOURS: z.coerce.number().int().min(1).max(720).default(48),
    EVENTS_PROBATION_EVENTS: z.coerce.number().int().min(0).max(20).default(3),
    EVENTS_MIN_ACCOUNT_AGE_DAYS: z.coerce.number().int().min(0).max(365).default(30),
    EVENTS_GOOD_STANDING_DAYS: z.coerce.number().int().min(0).max(365).default(90),
    EVENTS_CREATE_PER_DAY: z.coerce.number().int().min(1).max(50).default(3),
    EVENTS_JOIN_PER_DAY: z.coerce.number().int().min(1).max(200).default(20),
    EVENTS_REPORTS_PER_DAY: z.coerce.number().int().min(1).max(100).default(10),
    EVENTS_FEED_PER_PAGE: z.coerce.number().int().min(0).max(5).default(2),
    EVENTS_ARCHIVE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    EVENTS_DOCUMENT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    EVENTS_RATING_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    EVENTS_REMINDER_HOURS: z.coerce.number().int().min(1).max(48).default(2),
    EVENTS_PAUSE_UPHELD_REPORTS: z.coerce.number().int().min(1).max(20).default(2),
    EVENTS_PAUSE_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(60),
    EVENTS_PAUSE_MIN_RATING: z.coerce.number().min(1).max(5).default(2.5),
    EVENTS_PAUSE_MIN_RATINGS: z.coerce.number().int().min(2).max(100).default(5),
    EVENTS_EMERGENCY_NUMBERS: z
      .string()
      .max(400)
      .default('')
      .describe(
        'Comma-separated `label:number` pairs shown on event safety screens. Never hard-coded.',
      ),
    // Phase 21, People Search (ADRs 0087 to 0094). Every number is tunable.
    SEARCH_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `search.v1` flag when none is stored. Production keeps it false ' +
          'until the owner completes the search launch checklist.',
      ),
    SEARCH_CROSS_COLLEGE_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `search.cross_college` flag. Beta is same-college only (false).',
      ),
    SEARCH_PER_DAY: z.coerce.number().int().min(1).max(1000).default(30),
    SEARCH_PER_MINUTE: z.coerce.number().int().min(1).max(120).default(6),
    SEARCH_LIKES_PER_DAY: z.coerce.number().int().min(1).max(500).default(20),
    SEARCH_LIKE_WEEKS_PER_TARGET: z.coerce
      .number()
      .int()
      .min(1)
      .max(52)
      .default(1)
      .describe('A person can be liked from Search once per this many weeks.'),
    SEARCH_RANK_SECRET: secret
      .optional()
      .describe('HMAC key for the stable pseudo-random tie-break of results (ADR 0091).'),
    SEARCH_LOG_SECRET: secret
      .optional()
      .describe('HMAC key for the hashed query features in the search activity log (ADR 0092).'),
    SEARCH_LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    SEARCH_ANOMALY_SAME_TARGET: z.coerce
      .number()
      .int()
      .min(2)
      .max(1000)
      .default(5)
      .describe('Narrow searches that resolve to the same person, in 24 hours, before a flag.'),
    SEARCH_ANOMALY_BLOCKER_HITS: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(2)
      .describe('Searches that would have matched someone who blocked or passed you, in 24 hours.'),
    SEARCH_ANOMALY_VARIANTS: z.coerce
      .number()
      .int()
      .min(2)
      .max(1000)
      .default(8)
      .describe('Distinct narrow query variants in 10 minutes before a flag.'),
    SEARCH_ANOMALY_LIMIT_HITS: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(5)
      .describe('Times a person hits a search limit in 24 hours before a flag.'),
    SEARCH_ANOMALY_RESTRICT_COUNT: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(3)
      .describe('Anomalies in 7 days after which Search is restricted for the person (review).'),
    CDN_PURGE_URL: z
      .url()
      .optional()
      .describe(
        'Phase 20 (ADR 0082): the Cloudflare purge endpoint (`.../zones/{id}/purge_cache`). ' +
          'Unset = purge is logged only (development).',
      ),
    CDN_PURGE_TOKEN: z.string().min(10).optional().describe('Bearer token for the purge call.'),
    // Phase 19, Gossip (ADRs 0072 to 0078). Every number is tunable; none is a secret.
    GOSSIP_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'The default of the `gossip.v1` flag when none is stored. Production keeps it false ' +
          'until the owner completes the Gossip launch checklist.',
      ),
    GOSSIP_DISPLAY_NAME: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .default('Gossip')
      .describe('The name of the feature in the apps (config route). The product name may change.'),
    TEXT_MODERATION_PROVIDER: z
      .enum(['openai', 'fake'])
      .default('fake')
      .describe(
        'Gossip Layer 2 (ADR 0073). `fake` is for development, tests and CI. With Gossip on in ' +
          'production the API refuses to start unless this is `openai` and a key is set.',
      ),
    OPENAI_API_KEY: z
      .string()
      .min(8)
      .optional()
      .describe('Secret. Sent only to the OpenAI moderation endpoint; the post text only.'),
    OPENAI_MODERATION_MODEL: z.string().min(1).max(80).default('omni-moderation-latest'),
    OPENAI_MODERATION_ENDPOINT: z
      .url()
      .optional()
      .describe('Test-only override of the moderation endpoint (refused in production).'),
    OPENAI_MODERATION_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5000),
    GOSSIP_MODERATION_DAILY_QUOTA: z.coerce
      .number()
      .int()
      .min(1)
      .max(10_000_000)
      .default(20_000)
      .describe('Moderation calls a day; past it posts are held, never published.'),
    GOSSIP_MODERATION_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
    GOSSIP_MODERATION_BLOCK_SCORE: z.coerce.number().min(0.01).max(1).default(0.5),
    GOSSIP_MODERATION_HOLD_SCORE: z.coerce.number().min(0).max(1).default(0.15),
    GOSSIP_MODERATION_THRESHOLDS_JSON: z
      .string()
      .max(2000)
      .default('{}')
      .describe('Per-category block thresholds, e.g. {"violence":0.4,"self-harm":0.3}.'),
    GOSSIP_MIN_ACCOUNT_AGE_DAYS: z.coerce.number().int().min(0).max(365).default(7),
    GOSSIP_POSTS_PER_DAY: z.coerce.number().int().min(1).max(50).default(3),
    GOSSIP_COOLDOWN_MINUTES: z.coerce.number().int().min(0).max(1440).default(10),
    GOSSIP_MIN_CHARS: z.coerce.number().int().min(1).max(500).default(10),
    GOSSIP_MAX_CHARS: z.coerce.number().int().min(10).max(2000).default(500),
    GOSSIP_POST_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    GOSSIP_PURGE_DAYS: z.coerce.number().int().min(0).max(365).default(30),
    GOSSIP_BLOCKED_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    GOSSIP_FEED_DELAY_MINUTES: z.coerce.number().int().min(0).max(1440).default(60),
    GOSSIP_FEED_PER_PAGE: z.coerce.number().int().min(0).max(10).default(2),
    GOSSIP_FEED_CACHE_SECONDS: z.coerce.number().int().min(0).max(600).default(30),
    GOSSIP_AUTORESTRICT_BLOCKED: z.coerce.number().int().min(2).max(50).default(3),
    GOSSIP_REPORTS_HIDE_WEIGHT: z.coerce.number().min(1).max(50).default(3),
    GOSSIP_POST_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(10),
    GOSSIP_READ_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(60),
    GOSSIP_PRECHECK_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(30),
    GOSSIP_REACT_PER_MINUTE: z.coerce.number().int().min(1).max(600).default(60),
    GOSSIP_REPORTS_PER_HOUR: z.coerce.number().int().min(1).max(200).default(10),
    GOSSIP_NAMES_CACHE_SECONDS: z.coerce.number().int().min(0).max(3600).default(300),
    GOSSIP_ROLL_REGEX: z
      .string()
      .max(200)
      .optional()
      .describe('Default roll or enrolment number pattern when a college has none of its own.'),
    GOSSIP_SAFETY_HELP_URL: z.url().optional().describe('The Vouch safety help page.'),
    GOSSIP_SUPPORT_SELF_HARM_JSON: z
      .string()
      .max(4000)
      .default('[]')
      .describe('Helplines shown after a self-harm post: [{"label","phone","url","email"}].'),
    GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON: z
      .string()
      .max(4000)
      .default('[]')
      .describe(
        'Support shown after a sexual-violence post (committee, women helplines): ' +
          '[{"label","phone","url","email"}].',
      ),
    CLUB_MAX_POSTERS: z.coerce.number().int().min(1).max(20).default(3),
    CLUB_GRANT_MONTHS: z.coerce.number().int().min(1).max(24).default(12),
    CLUB_GRANT_REMINDER_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    CLUB_PROOF_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    CLUB_POSTS_PER_DAY: z.coerce.number().int().min(1).max(50).default(5),
    CLUB_PREMOD_POSTS: z.coerce.number().int().min(0).max(50).default(3),
    CLUB_AUTOPUBLISH: z.stringbool().default(true),
    CLUB_REQUESTS_PER_DAY: z.coerce.number().int().min(1).max(20).default(3),
    CLUB_GUIDELINES_VERSION: z.string().min(1).max(40).default('2026-12-draft'),
    FEED_CACHE_SECONDS: z.coerce.number().int().min(0).max(600).default(30),
    FEED_MAX_PINS: z.coerce.number().int().min(0).max(10).default(3),
    FEED_SHORTENER_HOSTS: z
      .string()
      .max(2000)
      .default('')
      .describe('Comma-separated hosts added to the built-in shortener list.'),
    FEED_BLOCKED_TERMS: z
      .string()
      .max(4000)
      .default('')
      .describe(
        'Comma-separated terms added to the built-in list; a match sends a post to review.',
      ),
    // Phase 25 (ADRs 0122–0128): the redesigned feed.
    FEED_V2_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `feed.v2` flag (new feed UI, /v1/feed/v2, highlights).'),
    // Phase 26: College Hub (campuses, nav chip, /college) and College Clubs (pages, members).
    COLLEGE_HUB_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `college_hub.v1` flag (campus, nav chip, College Hub).'),
    CLUBS_ENABLED: z
      .stringbool()
      .default(false)
      .describe('The default of the `clubs.v1` flag (club directory, club pages, members).'),
    GOSSIP_FEED_RATIO: z.coerce
      .number()
      .int()
      .min(1)
      .max(20)
      .default(4)
      .describe('Feed v2: at most one gossip card in this many (never more than 2 in a row).'),
    FEED_V2_CANDIDATES: z.coerce
      .number()
      .int()
      .min(50)
      .max(1000)
      .default(300)
      .describe('Feed v2: how many recent club posts are ranked per paging session.'),
    CLUB_LIKES_PER_HOUR: z.coerce.number().int().min(10).max(2000).default(240),
    // Phase 26: the feed weight of posts from clubs I follow, and how long a member invite lasts.
    CLUB_FOLLOW_BOOST: z.coerce.number().min(1).max(10).default(2),
    CLUB_INVITE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    FEED_ENABLED: z
      .stringbool()
      .default(false)
      .describe(
        'Owner decision D1: the club feed when no "club.feed" flag is stored. Off by default ' +
          '(Phase 27, matching production); staging and local .env set true. Admins store the ' +
          'flag with a `users` rule (test accounts by public id), changed at runtime with no ' +
          'redeploy (docs/runbooks/club-feed.md).',
      ),

    // Phase 16: interaction tracking for recommendations (ADRs 0054–0057)
    RECS_TRACKING_ENABLED: z
      .stringbool()
      .default(true)
      .describe(
        'Owner decision D5: the default of the "recs.tracking" flag when none is stored. On in ' +
          'code and in staging; OFF in production at launch until the notice is reviewed. A ' +
          'stored flag decides once it exists; its killSwitch rule turns everything off within ' +
          'the 30 s flag cache.',
      ),
    INTERACTIONS_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(30)
      .max(365)
      .default(180)
      .describe('Monthly partitions older than this are dropped (all kinds but impressions).'),
    INTERACTIONS_IMPRESSION_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(7)
      .max(365)
      .default(60)
      .describe('Owner decision D1: impression rows are deleted after this many days.'),
    INTERACTIONS_PARTITIONS_AHEAD: z.coerce.number().int().min(1).max(12).default(2),
    SIGNALS_BATCH_MAX: z.coerce.number().int().min(1).max(20).default(20),
    SIGNALS_PER_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .max(600)
      .default(60)
      .describe('Signal requests per user per minute (fails closed when Redis is down).'),

    // Observability
    SENTRY_DSN: z.url().optional(),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    METRICS_SCRAPE_TOKEN: secret
      .optional()
      .describe(
        'Bearer token for GET /internal/metrics on the public port (Grafana Cloud scrape, ' +
          'Phase 15). Unset: the route does not exist; /metrics on METRICS_PORT always does.',
      ),
  })
  .superRefine((env, ctx) => {
    /** @param {string} path @param {string} message */
    const fail = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (env.GOSSIP_MIN_CHARS > env.GOSSIP_MAX_CHARS)
      fail('GOSSIP_MIN_CHARS', 'must not exceed GOSSIP_MAX_CHARS');
    if (env.GOSSIP_MODERATION_HOLD_SCORE > env.GOSSIP_MODERATION_BLOCK_SCORE)
      fail('GOSSIP_MODERATION_HOLD_SCORE', 'must not exceed GOSSIP_MODERATION_BLOCK_SCORE');
    for (const [key, value] of /** @type {[string, string][]} */ ([
      ['GOSSIP_SUPPORT_SELF_HARM_JSON', env.GOSSIP_SUPPORT_SELF_HARM_JSON],
      ['GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON', env.GOSSIP_SUPPORT_SEXUAL_VIOLENCE_JSON],
      ['GOSSIP_MODERATION_THRESHOLDS_JSON', env.GOSSIP_MODERATION_THRESHOLDS_JSON],
    ])) {
      try {
        const parsed = JSON.parse(value);
        if (typeof parsed !== 'object' || parsed === null) throw new Error('not an object');
      } catch {
        fail(key, 'must be valid JSON');
      }
    }
    if (env.RADAR_SESSION_MINUTES > env.RADAR_SESSION_MAX_MINUTES)
      fail('RADAR_SESSION_MINUTES', 'must not exceed RADAR_SESSION_MAX_MINUTES');
    if (env.EMAIL_PROVIDER === 'resend' && !env.RESEND_API_KEY)
      fail('RESEND_API_KEY', 'required for resend');
    if (env.EMAIL_PROVIDER !== 'console' && !env.EMAIL_FROM)
      fail('EMAIL_FROM', 'required for real email');
    if (env.CAPTCHA_PROVIDER === 'turnstile' && !env.TURNSTILE_SECRET_KEY) {
      fail('TURNSTILE_SECRET_KEY', 'required for turnstile');
    }
    if (!env.R2_ENDPOINT && !env.R2_ACCOUNT_ID) {
      fail('R2_ACCOUNT_ID', 'required for Cloudflare R2 (or set R2_ENDPOINT locally)');
    }
    const keyless = env.MODERATION_PROVIDER === 'dev' || env.MODERATION_PROVIDER === 'manual';
    if (!keyless && !env.MODERATION_API_KEY) {
      fail('MODERATION_API_KEY', 'required for a real moderation provider');
    }
    if (env.MODERATION_PROVIDER === 'rekognition' && !env.MODERATION_AWS_ACCESS_KEY_ID) {
      fail('MODERATION_AWS_ACCESS_KEY_ID', 'required for rekognition');
    }
    if (env.SMS_PROVIDER === 'msg91') {
      if (!env.MSG91_AUTH_KEY) fail('MSG91_AUTH_KEY', 'required for msg91');
      if (!env.MSG91_TEMPLATE_ID) fail('MSG91_TEMPLATE_ID', 'required for msg91');
      if (!env.DLT_ENTITY_ID) fail('DLT_ENTITY_ID', 'required for msg91');
    }
    if (env.FACE_PROVIDER === 'rekognition') {
      const why = 'required for rekognition face verification';
      if (!env.FACE_AWS_ACCESS_KEY_ID) fail('FACE_AWS_ACCESS_KEY_ID', why);
      if (!env.FACE_AWS_SECRET_ACCESS_KEY) fail('FACE_AWS_SECRET_ACCESS_KEY', why);
      if (!env.FACE_LIVENESS_CLIENT_ROLE_ARN) fail('FACE_LIVENESS_CLIENT_ROLE_ARN', why);
    }
    if (env.MODERATION_REVIEW_CONFIDENCE > env.MODERATION_REJECT_CONFIDENCE) {
      fail('MODERATION_REVIEW_CONFIDENCE', 'must not exceed MODERATION_REJECT_CONFIDENCE');
    }

    if (env.NODE_ENV !== 'production') return;
    if (env.EMAIL_PROVIDER === 'console') fail('EMAIL_PROVIDER', 'console is development-only');
    if (env.CAPTCHA_PROVIDER === 'dev') fail('CAPTCHA_PROVIDER', 'dev is development-only');
    if (env.PUSH_PROVIDER === 'log') fail('PUSH_PROVIDER', 'log is development-only');
    if (env.MODERATION_PROVIDER === 'dev') fail('MODERATION_PROVIDER', 'dev is development-only');
    if (!env.ADMIN_TOTP_KEY) fail('ADMIN_TOTP_KEY', 'required in production');
    if (env.MODERATION_ENDPOINT) fail('MODERATION_ENDPOINT', 'the endpoint override is test-only');
    if (env.R2_ENDPOINT && !env.R2_ENDPOINT.startsWith('https://')) {
      fail('R2_ENDPOINT', 'must be an https S3 endpoint in production');
    }
    if (!env.PII_ENCRYPTION_KEY) fail('PII_ENCRYPTION_KEY', 'required in production');
    if (env.RADAR_ENABLED && env.SUPPORT_EMAIL.endsWith('.example'))
      fail(
        'SUPPORT_EMAIL',
        'set a real, monitored address in production when RADAR_ENABLED is true',
      );
    if (env.RADAR_ENABLED && !env.RADAR_ZONE_SECRET)
      fail('RADAR_ZONE_SECRET', 'required in production when RADAR_ENABLED is true');
    if (env.RADAR_ENABLED && !env.RADAR_ANGLE_SECRET)
      fail('RADAR_ANGLE_SECRET', 'required in production when RADAR_ENABLED is true');
    if (env.GOSSIP_ENABLED && env.TEXT_MODERATION_PROVIDER === 'fake')
      fail(
        'TEXT_MODERATION_PROVIDER',
        'fake is development-only; Gossip needs openai in production',
      );
    if (env.SEARCH_ENABLED && !env.SEARCH_RANK_SECRET)
      fail('SEARCH_RANK_SECRET', 'required in production when SEARCH_ENABLED is true');
    if (env.SEARCH_ENABLED && !env.SEARCH_LOG_SECRET)
      fail('SEARCH_LOG_SECRET', 'required in production when SEARCH_ENABLED is true');
    if (env.GOSSIP_ENABLED && !env.OPENAI_API_KEY)
      fail('OPENAI_API_KEY', 'required in production when GOSSIP_ENABLED is true');
    if (env.OPENAI_MODERATION_ENDPOINT)
      fail('OPENAI_MODERATION_ENDPOINT', 'the endpoint override is test-only');
    if (env.GOSSIP_ENABLED && env.SUPPORT_EMAIL.endsWith('.example'))
      fail(
        'SUPPORT_EMAIL',
        'set a real, monitored address in production when GOSSIP_ENABLED is true',
      );
    if (!env.PHONE_HMAC_SECRET) fail('PHONE_HMAC_SECRET', 'required in production');
    // An ID-card sign-up needs a phone code and a face check; with either service off it would
    // leave the account stuck, so it must be switched off too.
    if (env.ID_CARD_FALLBACK && (env.SMS_PROVIDER === 'off' || env.FACE_PROVIDER === 'off'))
      fail('ID_CARD_FALLBACK', 'must be false while SMS_PROVIDER or FACE_PROVIDER is off');
    if (!env.WEB_APP_URL) fail('WEB_APP_URL', 'required in production (links in emails)');
    if (env.SMS_PROVIDER === 'dev') fail('SMS_PROVIDER', 'dev is development-only');
    if (env.FACE_PROVIDER === 'dev') fail('FACE_PROVIDER', 'dev is development-only');
    if (env.SMS_ENDPOINT) fail('SMS_ENDPOINT', 'the endpoint override is test-only');
    if (env.FACE_ENDPOINT) fail('FACE_ENDPOINT', 'the endpoint override is test-only');
    // Phase 30 (ADR 0138): a face sign-up needs both services and apps that show face accounts
    // correctly. The same rule is checked again at run time (a stored flag can override this).
    // Phase 31 (ADR 0144): SMS is needed only while the phone step is required.
    if (env.FACE_SIGNUP_ENABLED && env.FACE_PROVIDER === 'off')
      fail('FACE_SIGNUP_ENABLED', 'must be false while FACE_PROVIDER is off');
    if (env.FACE_SIGNUP_ENABLED && env.FACE_SIGNUP_PHONE_REQUIRED && env.SMS_PROVIDER === 'off')
      fail(
        'FACE_SIGNUP_ENABLED',
        'must be false while SMS_PROVIDER is off, unless FACE_SIGNUP_PHONE_REQUIRED is false',
      );
    if (env.FACE_SIGNUP_ENABLED && !versionAtLeast(env.APP_MIN_SUPPORTED_VERSION, '1.1.0'))
      fail('FACE_SIGNUP_ENABLED', 'needs APP_MIN_SUPPORTED_VERSION 1.1.0 or later');
  });

/** @typedef {z.output<typeof EnvSchema>} Env */
