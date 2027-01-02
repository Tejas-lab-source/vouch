// @ts-check
import { randomUUID } from 'node:crypto';
import { startTestStorage, TEST_STORAGE } from '@vouch/config/test/containers';
import { io as connect } from 'socket.io-client';
import { createAdminAccount } from '../../../scripts/admin-create.js';
import { createAdminCrypto } from '../../../src/modules/admin/adapters/crypto/node-crypto.js';
import { hotp, stepAt } from '../../../src/modules/admin/domain/totp.js';
import modules from '../../../src/modules/index.js';
import { createS3Storage } from '../../../src/modules/media/adapters/storage/s3.js';
import { createLogPush } from '../../../src/modules/notifications/adapters/push/log.js';
import { createDevFaceVerification } from '../../../src/modules/safety/adapters/face/dev.js';
import { createPlatform, startRole } from '../../../src/platform/boot.js';
import { loadConfig } from '../../../src/platform/config.js';
import { createLogger } from '../../../src/platform/logger.js';
import { eventually, makeKeys, startInfra, testEnv } from '../../platform/helpers.js';
import { jpegWithGps } from '../media/images.js';

export const DOMAIN = 'northfield.example.edu';
export const CLUSTER = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e60';
export const COLLEGE_ID = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f';
const CLUSTER_ID = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e60';
export const ADMIN_TOTP_KEY = Buffer.alloc(32, 7).toString('base64');
export const WAIT_MS = 45_000;
const DEFAULT_APP_VERSION = '1.0.0';
/** The notice the running backend asks for (its PRIVACY_NOTICE_VERSION); set by `startBackend`. */
let noticeVersion = '2026-12-draft-5';

export const SIGNUP = {
  birthDate: '2005-01-31',
  gradYear: 2028,
  /** Phase 32: the consent names the notice the backend runs with (face tests use draft-5). */
  get consent() {
    return { noticeVersion, purposes: ['matching'] };
  },
};

/**
 * Phase 32 (ADR 0145): face sign-up is available only with a notice that describes it, so the
 * face tests start the backend with this setting.
 */
export const FACE_NOTICE = Object.freeze({ PRIVACY_NOTICE_VERSION: '2026-12-draft-5' });

/**
 * The Phase 10 backend stack: Postgres, Redis and S3 storage (Testcontainers), one `all`
 * runtime listening on a random port (REST, sockets and workers), captured email, alerts and
 * pushes, a switchable content check, and admin accounts with real TOTP sign-in.
 * @param {Record<string, string>} [env]
 * @param {{ logStream?: import('pino').DestinationStream, createPrivateBucket?: boolean }} [options]  `logStream` captures every log line at debug level (Radar's sentinel scan).
 */
export async function startBackend(env = {}, options = {}) {
  // Phase 30: the apps send the minimum supported version when a test raises it.
  const H = { 'x-app-version': env.APP_MIN_SUPPORTED_VERSION ?? DEFAULT_APP_VERSION };
  noticeVersion = env.PRIVACY_NOTICE_VERSION ?? '2026-12-draft-5';
  const [infra, s3] = await Promise.all([startInfra(), startTestStorage()]);
  const keys = await makeKeys({ kid: 'active-1' });
  await infra.admin`INSERT INTO platform.campus_clusters (id, name, city) VALUES (${CLUSTER_ID}, 'Test', 'Pune')`;
  await infra.admin`INSERT INTO platform.colleges (id, name, email_domains, cluster_id, city)
    VALUES (${COLLEGE_ID}, 'Northfield Institute', ${[DOMAIN]}, ${CLUSTER_ID}, 'Pune')`;
  const storage = createS3Storage({
    endpoint: s3.endpoint,
    accessKeyId: TEST_STORAGE.accessKeyId,
    secretAccessKey: TEST_STORAGE.secretAccessKey,
    bucket: TEST_STORAGE.bucket,
  });
  await eventually(
    () =>
      storage.ensureBucket().then(
        () => true,
        () => false,
      ),
    WAIT_MS,
  );
  await storage.write('uploads/warm-up', Buffer.from('x'), { contentType: 'text/plain' });
  // Upload fix (ADR 0146): the private bucket for verification images, when a test sets one
  // (`options.createPrivateBucket: false` leaves it missing, to test storage failures).
  const privateStorage = env.R2_PRIVATE_BUCKET
    ? createS3Storage({
        endpoint: s3.endpoint,
        accessKeyId: TEST_STORAGE.accessKeyId,
        secretAccessKey: TEST_STORAGE.secretAccessKey,
        bucket: env.R2_PRIVATE_BUCKET,
      })
    : null;
  if (privateStorage && options.createPrivateBucket !== false) await privateStorage.ensureBucket();

  /** @type {{ to: string, code: string }[]} */
  const mail = [];
  /** @type {{ to: string, subject: string, text: string }[]} */
  const notices = [];
  /** @type {{ to: string, subject: string, text: string }[]} */
  const alerts = [];
  /** @type {(import('../../../src/modules/notifications/ports.js').PushMessage & { at: number })[]} */
  const pushes = [];
  /** SMS codes (Phase 15A, Path 2). @type {{ to: string, code: string }[]} */
  const sms = [];
  const invalidTokens = new Set();
  const moderation = { verdict: /** @type {'approve' | 'reject' | 'review'} */ ('approve') };

  const metricsPort = () => String(20_000 + Math.floor(Math.random() * 10_000));
  /** @type {Record<string, string>} */
  const baseEnv = {
    ROLE: 'all',
    PORT: '0',
    METRICS_PORT: metricsPort(),
    DATABASE_URL: infra.appUrl,
    REDIS_URL: infra.redisUrl,
    JWT_SIGNING_KEYS: keys.json,
    JWT_ACTIVE_KID: keys.kid,
    R2_ENDPOINT: s3.endpoint,
    R2_ACCESS_KEY_ID: TEST_STORAGE.accessKeyId,
    R2_SECRET_ACCESS_KEY: TEST_STORAGE.secretAccessKey,
    R2_BUCKET: TEST_STORAGE.bucket,
    CDN_BASE_URL: s3.publicBaseUrl,
    ADMIN_TOTP_KEY,
    ADMIN_ALERT_EMAIL: 'moderation@example.com',
    SHUTDOWN_DRAIN_MS: '2000',
    // Phase 27: club.feed is off by default in code now (as in production); the suites were
    // written with it on, so the harness turns it on. A test can still pass 'false'.
    FEED_ENABLED: 'true',
    ...env,
  };
  const config = loadConfig(testEnv(baseEnv));
  const logger = createLogger({
    level: /** @type {any} */ (options.logStream ? 'debug' : (process.env.P10_LOG ?? 'silent')),
    ...(options.logStream ? { destination: options.logStream } : {}),
  });
  const devFace = createDevFaceVerification();
  /** @type {{ source: Buffer, target: Buffer }[]} */
  const faceCompares = [];
  const face = {
    ...devFace,
    compareFaces: async (/** @type {Buffer} */ source, /** @type {Buffer} */ target) => {
      faceCompares.push({ source, target });
      return devFace.compareFaces(source, target);
    },
  };
  const platform = await createPlatform({ config, logger });
  const overrides = {
    identity: {
      // Accepts every bot-check token except 'bad-captcha', so a failed check can be tested.
      captcha: { verify: async (/** @type {string} */ token) => token !== 'bad-captcha' },
      email: {
        sendOtp: async (/** @type {any} */ m) => void mail.push({ to: m.to, code: m.code }),
        sendNotice: async (/** @type {any} */ m) => void notices.push(m),
      },
      sms: {
        name: 'test',
        sendOtp: async (/** @type {any} */ m) => void sms.push({ to: m.to, code: m.code }),
      },
    },
    // Phase 15A: the dev face provider, with every 1:1 comparison recorded (owner rule:
    // a requested face check is never compared with the profile photos).
    safety: { face },
    media: {
      contentCheck: {
        check: async () => ({ verdict: moderation.verdict, reasons: [], provider: 'test' }),
      },
    },
    notifications: {
      push: createLogPush({
        logger,
        sink: (m) => void pushes.push({ ...m, at: performance.now() }),
        invalidTokens,
      }),
      email: { send: async (/** @type {any} */ m) => void alerts.push(m) },
    },
  };
  /** @type {any} */
  const app = await startRole({
    platform: /** @type {any} */ ({ ...platform, overrides }),
    modules,
    listen: true,
  });
  const url = `http://127.0.0.1:${app.http.server.address().port}`;
  let n = 0;
  /** Extra runtimes started by `startInstance`, stopped first. @type {any[]} */
  const extras = [];

  /** @param {string} token */
  const auth = (token) => ({ ...H, authorization: `Bearer ${token}` });

  /**
   * An HTTP call through Fastify's inject.
   * @param {string} method @param {string} path
   * @param {{ token?: string, body?: unknown, headers?: Record<string, string> }} [opts]
   */
  async function call(method, path, opts = {}) {
    return callOn(app, method, path, opts);
  }

  /**
   * An HTTP call to one runtime through Fastify's inject.
   * @param {any} target @param {string} method @param {string} path
   * @param {{ token?: string, body?: unknown, headers?: Record<string, string> }} [opts]
   */
  async function callOn(target, method, path, { token, body, headers = {} } = {}) {
    const response = await target.http.inject({
      method,
      url: path,
      headers: {
        ...H,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method === 'POST' || method === 'DELETE'
          ? { 'idempotency-key': `k-${++n}-${Date.now()}` }
          : {}),
        ...headers,
      },
      ...(body !== undefined ? { payload: /** @type {any} */ (body) } : {}),
    });
    return { status: response.statusCode, body: response.body ? response.json() : null };
  }

  /**
   * Signs up through OTP. Returns the tokens, public id and internal id.
   * @param {{ email?: string, verification?: 'id_card', collegeId?: string }} [opts]
   */
  async function signUp(opts = {}) {
    const email = opts.email ?? `p10-${++n}-${randomUUID().slice(0, 8)}@${DOMAIN}`;
    const extra = opts.verification ? { verification: opts.verification } : {};
    const otp = await call('POST', '/v1/auth/otp', {
      body: { email, turnstileToken: 'dev', ...extra },
    });
    if (otp.status !== 200) throw new Error(`otp ${otp.status} ${JSON.stringify(otp.body)}`);
    const code = mail.filter((m) => m.to === email.toLowerCase()).at(-1)?.code;
    const verified = await call('POST', '/v1/auth/verify', {
      body: {
        email,
        code,
        device: { platform: 'ios' },
        signup: {
          ...SIGNUP,
          ...(opts.collegeId ? { collegeId: opts.collegeId } : {}),
          // Phase 15A: a Path 2 sign-up gives the separate biometric consent.
          ...(opts.verification === 'id_card' ? { biometricConsent: true } : {}),
        },
        ...extra,
      },
    });
    if (verified.status !== 200) {
      throw new Error(`verify ${verified.status} ${JSON.stringify(verified.body)}`);
    }
    const [row] =
      await infra.admin`SELECT id FROM identity.users WHERE public_id = ${verified.body.user.userId}`;
    return {
      email,
      token: /** @type {string} */ (verified.body.tokens.accessToken),
      refreshToken: /** @type {string} */ (verified.body.tokens.refreshToken),
      publicId: /** @type {string} */ (verified.body.user.userId),
      id: /** @type {string} */ (row.id),
      status: verified.body.user.status,
    };
  }

  /**
   * Phase 30: the phone-first face sign-up up to the account (`pending_review`, method `face`).
   * @param {{ email?: string, phone?: string, deviceId?: string, collegeId?: string, signup?: Record<string, unknown> }} [opts]
   */
  async function signUpFace(opts = {}) {
    const deviceId = opts.deviceId ?? randomUUID();
    const phone = opts.phone ?? `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const sent = await call('POST', '/v1/auth/signup/phone/otp', {
      body: { phone, turnstileToken: 'dev', deviceId },
    });
    if (sent.status !== 200)
      throw new Error(`phone otp ${sent.status} ${JSON.stringify(sent.body)}`);
    const smsCode = sms.filter((m) => m.to.endsWith(phone.slice(-10))).at(-1)?.code;
    const ticket = await call('POST', '/v1/auth/signup/phone/verify', {
      body: { phone, code: smsCode, deviceId },
    });
    if (ticket.status !== 200)
      throw new Error(`phone verify ${ticket.status} ${JSON.stringify(ticket.body)}`);
    const email = opts.email ?? `face-${++n}-${randomUUID().slice(0, 8)}@gmail.example`;
    const otp = await call('POST', '/v1/auth/otp', {
      body: { email, turnstileToken: 'dev', verification: 'face' },
    });
    if (otp.status !== 200) throw new Error(`otp ${otp.status} ${JSON.stringify(otp.body)}`);
    const code = mail.filter((m) => m.to === email.toLowerCase()).at(-1)?.code;
    const verified = await call('POST', '/v1/auth/verify', {
      body: {
        email,
        code,
        device: { platform: 'ios' },
        verification: 'face',
        signup: {
          ...SIGNUP,
          collegeId: opts.collegeId ?? COLLEGE_ID,
          biometricConsent: true,
          signupTicket: ticket.body.signupTicket,
          signupDeviceId: deviceId,
          ...opts.signup,
        },
      },
    });
    if (verified.status !== 200) {
      throw new Error(`verify ${verified.status} ${JSON.stringify(verified.body)}`);
    }
    const [row] =
      await infra.admin`SELECT id FROM identity.users WHERE public_id = ${verified.body.user.userId}`;
    return {
      email,
      phone,
      deviceId,
      token: /** @type {string} */ (verified.body.tokens.accessToken),
      refreshToken: /** @type {string} */ (verified.body.tokens.refreshToken),
      publicId: /** @type {string} */ (verified.body.user.userId),
      id: /** @type {string} */ (row.id),
      status: verified.body.user.status,
    };
  }

  /**
   * Phase 31 (ADR 0144): the face sign-up without the phone step (FACE_SIGNUP_PHONE_REQUIRED
   * false): any email → code → details, with the device id and no ticket. `via` sends the
   * requests through another instance (`startInstance`), e.g. one with other settings.
   * @param {{ email?: string, deviceId?: string, collegeId?: string, signup?: Record<string, unknown>, via?: typeof call }} [opts]
   */
  async function signUpFaceNoPhone(opts = {}) {
    const at = opts.via ?? call;
    const deviceId = opts.deviceId ?? randomUUID();
    const email = opts.email ?? `face-${++n}-${randomUUID().slice(0, 8)}@gmail.example`;
    const otp = await at('POST', '/v1/auth/otp', {
      body: { email, turnstileToken: 'dev', verification: 'face', deviceId },
    });
    if (otp.status !== 200) throw new Error(`otp ${otp.status} ${JSON.stringify(otp.body)}`);
    const code = mail.filter((m) => m.to === email.toLowerCase()).at(-1)?.code;
    const verified = await at('POST', '/v1/auth/verify', {
      body: {
        email,
        code,
        device: { platform: 'ios' },
        verification: 'face',
        signup: {
          ...SIGNUP,
          collegeId: opts.collegeId ?? COLLEGE_ID,
          biometricConsent: true,
          signupDeviceId: deviceId,
          ...opts.signup,
        },
      },
    });
    if (verified.status !== 200) {
      throw new Error(`verify ${verified.status} ${JSON.stringify(verified.body)}`);
    }
    const [row] =
      await infra.admin`SELECT id FROM identity.users WHERE public_id = ${verified.body.user.userId}`;
    return {
      email,
      phone: null,
      deviceId,
      token: /** @type {string} */ (verified.body.tokens.accessToken),
      refreshToken: /** @type {string} */ (verified.body.tokens.refreshToken),
      publicId: /** @type {string} */ (verified.body.user.userId),
      id: /** @type {string} */ (row.id),
      status: verified.body.user.status,
    };
  }

  /** A fresh access token for a user id (the test signing key). @param {string} id */
  const tokenFor = (id) => keys.sign({ sub: id, sid: randomUUID() });

  /**
   * Upload fix (ADR 0146): sends image bytes to an API upload path (a verification target's
   * `url`, or `/v1/media/uploads/{id}/content`) as the signed-in user, the way the apps do.
   * @param {string} token @param {{ url: string } | string} target @param {Buffer} bytes
   * @param {string} [contentType]
   */
  async function sendImage(token, target, bytes, contentType = 'image/jpeg') {
    const path = typeof target === 'string' ? target : new URL(target.url).pathname;
    const response = await app.http.inject({
      method: 'PUT',
      url: path,
      headers: { ...H, authorization: `Bearer ${token}`, 'content-type': contentType },
      payload: bytes,
    });
    return { status: response.statusCode, body: response.body ? response.json() : null };
  }

  /**
   * Uploads one photo the way the apps do: create → send the bytes to the API → confirm.
   * @param {string} token
   */
  async function uploadPhoto(token) {
    const bytes = await jpegWithGps({ width: 800, height: 1000 });
    const created = await call('POST', '/v1/media/uploads', {
      token,
      body: { contentType: 'image/jpeg', sizeBytes: bytes.length },
    });
    if (created.status !== 201) throw new Error(`upload ${created.status}`);
    const put = await sendImage(token, `/v1/media/uploads/${created.body.uploadId}/content`, bytes);
    if (put.status !== 200) throw new Error(`put ${put.status}`);
    await call('POST', `/v1/media/uploads/${created.body.uploadId}/confirm`, { token, body: {} });
    return /** @type {string} */ (created.body.uploadId);
  }

  /** @type {Set<string>} */
  const completed = new Set();

  /** @param {string} uploadId @param {string} status */
  const uploadReaches = (uploadId, status) =>
    eventually(async () => {
      const [row] = await infra.admin`SELECT status FROM media.uploads WHERE id = ${uploadId}`;
      return row?.status === status ? row : null;
    }, WAIT_MS);

  /**
   * A complete, visible profile: details plus two approved photos.
   * @param {{ token: string }} user
   * @param {{ name?: string, gender?: number, interestedIn?: number[] }} [details]
   */
  async function completeProfile(user, details = {}) {
    completed.add(/** @type {any} */ (user).id);
    const patched = await call('PATCH', '/v1/me/profile', {
      token: user.token,
      body: {
        name: details.name ?? 'Asha',
        gender: details.gender ?? 0,
        interestedIn: details.interestedIn ?? [0, 1, 2],
        // Phase 16: the active-profile requirements (ADR 0051).
        bio: 'A complete bio that is comfortably longer than thirty characters.',
        lookingFor: 'long_term',
        interests: [101, 201, 301],
      },
    });
    if (patched.status !== 200)
      throw new Error(`profile ${patched.status} ${JSON.stringify(patched.body)}`);
    const prompts = await call('PUT', '/v1/me/profile/sections/prompts', {
      token: user.token,
      body: {
        schemaVersion: 1,
        position: 0,
        data: { items: [{ promptId: 1, answer: 'Chai, a long walk and no plans.' }] },
      },
    });
    if (prompts.status !== 200)
      throw new Error(`prompts ${prompts.status} ${JSON.stringify(prompts.body)}`);
    moderation.verdict = 'approve';
    for (const id of [await uploadPhoto(user.token), await uploadPhoto(user.token)]) {
      await uploadReaches(id, 'approved');
    }
    await eventually(async () => {
      const profile = await call('GET', '/v1/me/profile', { token: user.token });
      return profile.body?.status === 'active' ? profile : null;
    }, WAIT_MS);
  }

  /**
   * Phase 25: marks a user's profile active directly (for feed tests that only need the
   * pending/active distinction, not a real profile).
   * @param {{ id: string }} user
   */
  async function activateProfile(user) {
    // The profile row is made by a consumer of the sign-up event, so wait for it.
    const done = await eventually(async () => {
      const rows = await infra.admin`UPDATE profiles.profiles SET status = 'active',
          name = COALESCE(name, 'Test'), gender = COALESCE(gender, 0),
          interested_in = CASE WHEN cardinality(interested_in) > 0 THEN interested_in
            ELSE '{0,1,2}' END,
          looking_for = COALESCE(looking_for, 'long_term'),
          bio = COALESCE(bio, 'A complete bio that is comfortably longer than thirty characters.'),
          interests = CASE WHEN cardinality(interests) >= 3 THEN interests ELSE '{101,201,301}' END
        WHERE user_id = ${user.id} RETURNING user_id`;
      return rows.length === 1 ? true : null;
    }, WAIT_MS);
    if (!done) throw new Error('no profile row to activate');
  }

  /** A connected socket for a user. @param {string} token */
  async function socket(token) {
    return socketAt(url, token);
  }

  /** A socket connected to one runtime's URL. @param {string} at @param {string} token */
  async function socketAt(at, token) {
    const s = connect(at, {
      transports: ['websocket'],
      auth: { token },
      reconnection: false,
      forceNew: true,
    });
    await new Promise((resolve, reject) => {
      s.once('connect', () => resolve(undefined));
      s.once('connect_error', reject);
    });
    return s;
  }

  /** Registers a push token on the user's current device. @param {string} token @param {string} pushToken */
  const registerPush = (token, pushToken) =>
    call('POST', '/v1/devices', { token, body: { pushToken, platform: 'ios' } });

  /**
   * Phase 33: likes and "Other updates" pushes are off by default. Tests that expect one turn
   * the switch on through the same endpoint the apps use.
   * @param {string} token
   * @param {{ pushLikesDigest?: boolean, pushUpdates?: boolean }} on
   */
  const optInPush = async (token, on) => {
    const res = await call('PUT', '/v1/me/notification-prefs', {
      token,
      body: {
        pushMatches: true,
        pushMessages: true,
        pushLikesDigest: false,
        pushUpdates: false,
        quietHours: null,
        timezone: 'Asia/Kolkata',
        ...on,
      },
    });
    if (res.status !== 200) throw new Error(`optInPush failed: ${res.status}`);
    return res;
  };

  /**
   * Two users who matched through the real swipe flow (each served to the other).
   * @param {any} a @param {any} b
   */
  async function match(a, b) {
    // Swipes need visible profiles on both sides.
    for (const user of [a, b]) {
      if (!completed.has(user.id)) await completeProfile(user, { gender: completed.size % 2 });
    }
    const redis = app.platform.redis.command;
    /**
     * Likes `to` as `from`. A deck build can rewrite the served set right after it is seeded
     * here, so NOT_SERVED is retried a few times.
     * @param {any} from @param {any} to
     */
    const like = async (from, to) => {
      for (let attempt = 0; ; attempt += 1) {
        await redis.sadd(`discovery:served:${from.id}`, to.id);
        const res = await call('POST', '/v1/swipes', {
          token: from.token,
          body: { swipeId: randomUUID(), targetId: to.publicId, direction: 'like' },
        });
        if (res.body?.error?.code !== 'NOT_SERVED' || attempt === 5) return res;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    };
    await like(a, b);
    const liked = await like(b, a);
    if (!liked.body?.matched) throw new Error(`no match ${JSON.stringify(liked.body)}`);
    const matchId = /** @type {string} */ (liked.body.matchId);
    await eventually(
      async () =>
        (await infra.admin`SELECT 1 FROM chat.conversations WHERE id = ${matchId}`).length === 1,
      WAIT_MS,
    );
    return matchId;
  }

  const adminCrypto = createAdminCrypto({
    totpKey: Buffer.from(ADMIN_TOTP_KEY, 'base64'),
    emailHmacSecret: config.EMAIL_HMAC_SECRET,
  });
  /** @type {Map<string, number>} */
  const lastStep = new Map();

  /**
   * Creates a staff account with the real script function. Returns a `login` that computes the
   * current TOTP code (waiting for a fresh step when the last one was used).
   * @param {'moderator' | 'admin'} role
   */
  async function createStaff(role) {
    const email = `${role}-${++n}@staff.example.com`;
    const password = `correct horse battery ${n}`;
    const { id, secret } = await createAdminAccount({
      db: app.platform.db,
      crypto: adminCrypto,
      newId: app.platform.newId,
      email,
      name: `${role} ${n}`,
      role,
      password,
      now: new Date(),
    });
    /** The current code; a code is accepted once, so this waits for the next step if needed. */
    const code = async () => {
      let step = stepAt(new Date());
      while (step <= (lastStep.get(id) ?? -1)) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        step = stepAt(new Date());
      }
      lastStep.set(id, step);
      return hotp(adminCrypto.hmacSha1, secret, step);
    };
    const login = async () => {
      const res = await call('POST', '/v1/admin/auth/login', {
        body: { email, password, totp: await code() },
      });
      if (res.status !== 200)
        throw new Error(`admin login ${res.status} ${JSON.stringify(res.body)}`);
      return /** @type {string} */ (res.body.accessToken);
    };
    return { id, email, password, secret, code, login };
  }

  /** Audit entries, oldest first. */
  const auditRows = () =>
    infra.admin`SELECT action, target_type, target_id, details FROM admin.audit_log ORDER BY created_at, id`;
  /**
   * Audit entries once at least `count` are stored: they arrive through the outbox, a moment
   * after the action commits (ADR 0025).
   * @param {number} count
   */
  const auditRowsAtLeast = async (count) => {
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const rows = await auditRows();
      if (rows.length >= count || Date.now() > deadline) return rows;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  /**
   * Phase 27 (multi-instance readiness): another runtime on the same Postgres, Redis and
   * storage, as a second Render instance would be. `env` overrides the role and settings.
   * @param {Record<string, string>} [extraEnv]
   */
  async function startInstance(extraEnv = {}) {
    const cfg = loadConfig(testEnv({ ...baseEnv, METRICS_PORT: metricsPort(), ...extraEnv }));
    const other = await createPlatform({ config: cfg, logger });
    /** @type {any} */
    const runtime = await startRole({
      platform: /** @type {any} */ ({ ...other, overrides }),
      modules,
      listen: true,
    });
    extras.push(runtime);
    const at = `http://127.0.0.1:${runtime.http?.server.address().port}`;
    return {
      app: runtime,
      platform: other,
      url: at,
      /** @param {string} method @param {string} path @param {any} [opts] */
      call: (method, path, opts) => callOn(runtime, method, path, opts),
      /** @param {string} token */
      socket: (token) => socketAt(at, token),
    };
  }

  return {
    sms,
    face,
    faceCompares,
    storage,
    privateStorage,
    infra,
    s3,
    keys,
    app,
    url,
    mail,
    notices,
    alerts,
    pushes,
    invalidTokens,
    moderation,
    auth,
    call,
    signUp,
    signUpFace,
    signUpFaceNoPhone,
    tokenFor,
    uploadPhoto,
    sendImage,
    uploadReaches,
    completeProfile,
    activateProfile,
    socket,
    registerPush,
    optInPush,
    match,
    createStaff,
    auditRows,
    auditRowsAtLeast,
    startInstance,
    stop: async () => {
      for (const extra of extras) await extra.stop(10_000).catch(() => {});
      await app?.stop(10_000).catch(() => {});
      await Promise.all([infra.stop(), s3.stop()]);
    },
  };
}

/**
 * Collects a socket's events of one name.
 * @param {any} socket @param {string} event
 */
export function collect(socket, event) {
  /** @type {any[]} */
  const seen = [];
  socket.on(event, (/** @type {any} */ payload) => seen.push(payload));
  return seen;
}
