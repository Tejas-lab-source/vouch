// @ts-check
import {
  completeFaceCheck,
  completeFaceCheckFromLink,
  createFaceCheckWebLink,
  createIdDocumentUploads,
  createReferencePhotoUpload,
  getVerificationStatus,
  requestPhoneOtp,
  startFaceCheck,
  startFaceCheckFromLink,
  submitIdCard,
  submitReferencePhoto,
  uploadVerificationImage,
  verifyPhone,
} from '@vouch/api-client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/** The verification status query key (Phase 15A, Path 2). */
export const VERIFICATION_KEY = /** @type {const} */ (['vouch', 'verification']);

/**
 * @typedef {{ phoneVerified: boolean, referencePhoto: boolean, faceCheck: string, idCard: string, accountCheck?: 'none' | 'checking' | 'passed' }} VerificationStatus
 */

/**
 * The next Path 2 step from the server's status, so web and mobile show the same order.
 * Phase 30 (ADR 0140): a face sign-up (`accountCheck` present) stops after the live check: it is
 * then active (`done`) or held for a person (`waiting`, "We're checking your account"). With
 * `upgrade`, an active face account sends its student ID: a fresh live check, then the ID.
 * @param {VerificationStatus | undefined} status
 * @param {{ upgrade?: boolean }} [options]
 * @returns {'loading' | 'phone' | 'reference' | 'face' | 'id' | 'waiting' | 'rejected' | 'done'}
 */
export function nextVerificationStep(status, { upgrade = false } = {}) {
  if (!status) return 'loading';
  if (status.idCard === 'approved') return 'done';
  if (status.idCard === 'pending') return 'waiting';
  if (status.accountCheck !== undefined) {
    if (status.accountCheck === 'checking') return 'waiting';
    if (status.accountCheck === 'passed' && !upgrade) return 'done';
    // A face sign-up whose check passed is being activated (a moment): nothing to do.
    if (isActivating(status)) return 'waiting';
  }
  // Phase 31 (ADR 0144): a face account's phone rule was applied when it was created, so a face
  // sign-up (or upgrade) never shows the phone step, even when it has no verified phone.
  if (!status.phoneVerified && status.accountCheck === undefined) return 'phone';
  if (!status.referencePhoto) return 'reference';
  if (status.faceCheck !== 'passed') return status.idCard === 'rejected' ? 'rejected' : 'face';
  return 'id';
}

/**
 * The progress steps of a face sign-up on the verify screen, continuing the sign-up's count:
 * phone, email, details, then the photo and the live check. Phase 31 (ADR 0144): an account
 * made without the phone step counts one step fewer.
 * @param {VerificationStatus | undefined} status
 * @returns {readonly ('phone' | 'email' | 'details' | 'reference' | 'face')[]}
 */
export function faceSignupSteps(status) {
  return status?.phoneVerified
    ? /** @type {const} */ (['phone', 'email', 'details', 'reference', 'face'])
    : /** @type {const} */ (['email', 'details', 'reference', 'face']);
}

/**
 * True while a face sign-up's live check has passed and the account is being activated.
 * @param {VerificationStatus | undefined} status
 */
export function isActivating(status) {
  return status?.accountCheck === 'none' && status.faceCheck === 'passed';
}

/**
 * True when a face sign-up has nothing left to do here and should enter the app.
 * @param {VerificationStatus | undefined} status @param {{ upgrade?: boolean }} [options]
 */
export function faceSignupDone(status, { upgrade = false } = {}) {
  return !upgrade && status?.accountCheck === 'passed' && status.idCard !== 'pending';
}

/**
 * Upload fix (ADR 0146): sends one prepared verification image to the API over the signed-in
 * session. Verification images never go from the device to storage directly.
 * @param {import('@vouch/api-client').ApiClient} client
 * @param {{ uploadId?: string }} target  From a `create…Uploads` call.
 * @param {import('../photos/index.js').PreparedImage} image
 */
export async function sendVerificationImage(client, target, image) {
  if (!target.uploadId) throw new Error('upload target has no id');
  await uploadVerificationImage(client, {
    params: { uploadId: target.uploadId },
    binary: image.body,
  });
}

/** @param {import('../photos/index.js').PreparedImage} image */
const asImageFile = (image) => ({ contentType: image.contentType, sizeBytes: image.sizeBytes });

/** Path 2 steps as hooks. Every step refreshes the status, which drives the screen. */
/**
 * Phase 30: how often to look at the status again. A face sign-up whose live check passed is
 * activated in a moment (every 2 s); one being checked (its face template still being saved,
 * or a person reviewing it) can take longer, so every 30 s, and the app moves on by itself
 * once it is active. No polling otherwise.
 * @param {VerificationStatus | undefined} status
 * @returns {number | false}
 */
export function pollInterval(status) {
  if (isActivating(status)) return 2000;
  return status?.accountCheck === 'checking' ? 30_000 : false;
}

export function useVerification() {
  const { client, session, photoIo } = useServices();
  /**
   * Shrinks to at most 2048 px, fixes the rotation and re-encodes as JPEG on the device (as
   * profile photos are), so a large camera photo is never refused for its size.
   * @param {any} file
   */
  const prepare = (file) => {
    if (!photoIo) throw new Error('no photoIo service');
    return photoIo.prepare(file);
  };
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: VERIFICATION_KEY });
  const status = useQuery({
    queryKey: VERIFICATION_KEY,
    queryFn: () => getVerificationStatus(client),
    refetchInterval: (query) => pollInterval(query.state.data),
  });
  return {
    status,
    sendPhoneCode: useMutation({
      /** @param {string} phone */
      mutationFn: (phone) => requestPhoneOtp(client, { body: { phone } }),
    }),
    confirmPhone: useMutation({
      /** @param {{ phone: string, code: string }} body */
      mutationFn: (body) => verifyPhone(client, { body }),
      onSuccess: refresh,
    }),
    uploadReference: useMutation({
      /** @param {any} file  A picked image, as the platform's `photoIo.prepare` takes it. */
      mutationFn: async (file) => {
        const image = await prepare(file);
        const created = await createReferencePhotoUpload(client, {
          body: { photo: asImageFile(image) },
        });
        await sendVerificationImage(client, created.photo, image);
        return submitReferencePhoto(client, { body: { uploadId: created.uploadId } });
      },
      onSuccess: refresh,
    }),
    startFace: useMutation({ mutationFn: () => startFaceCheck(client, { body: {} }) }),
    finishFace: useMutation({
      /** @param {{ id: string, simulate?: 'pass' | 'spoof' | 'other_face' }} input */
      mutationFn: ({ id, simulate }) =>
        completeFaceCheck(client, { params: { id }, body: simulate ? { simulate } : {} }),
      onSuccess: refresh,
    }),
    webLink: useMutation({ mutationFn: () => createFaceCheckWebLink(client, { body: {} }) }),
    /**
     * Phase 30: once a face sign-up is active, the session is refreshed first (the access token
     * still says "waiting for review" until then; the new one is issued from the live status),
     * then every cached answer from while it was waiting (for example `ACCOUNT_PENDING_REVIEW`
     * from onboarding) is dropped, so nothing sends the member back here.
     */
    enterApp: async () => {
      await session.refresh();
      await queryClient.resetQueries();
    },
    uploadId: useMutation({
      /** @param {{ front: any, back: any }} files  Picked images, as `photoIo.prepare` takes them. */
      mutationFn: async ({ front, back }) => {
        const frontImage = await prepare(front);
        const backImage = await prepare(back);
        const created = await createIdDocumentUploads(client, {
          body: { front: asImageFile(frontImage), back: asImageFile(backImage) },
        });
        await sendVerificationImage(client, created.front, frontImage);
        await sendVerificationImage(client, created.back, backImage);
        return submitIdCard(client, { body: { submissionId: created.submissionId } });
      },
      onSuccess: refresh,
    }),
  };
}

/**
 * The face check from a web-fallback link (no sign-in in this browser): start, then finish.
 * @param {string} token
 */
export function useFaceCheckLink(token) {
  const { client } = useServices();
  return {
    start: useMutation({
      mutationFn: () => startFaceCheckFromLink(client, { body: { token } }),
    }),
    finish: useMutation({
      /** @param {{ faceCheckId: string, simulate?: 'pass' | 'spoof' | 'other_face' }} input */
      mutationFn: ({ faceCheckId, simulate }) =>
        completeFaceCheckFromLink(client, {
          body: { token, faceCheckId, ...(simulate ? { simulate } : {}) },
        }),
    }),
  };
}

/**
 * One face check attempt on a phone (Phase 15A): the native module if it can run, otherwise the
 * web fallback. Sign-up is never blocked by the native module: a missing module or a native
 * error yields `fallback`, and the caller offers "Finish your face check on the web".
 * @param {{
 *   start: () => Promise<{ faceCheckId: string, sessionId: string, provider: 'dev' | 'rekognition', credentials: any }>,
 *   finish: (input: { id: string }) => Promise<{ status: 'passed' | 'failed', attemptsLeftToday: number }>,
 *   nativeModule: null | { start: (input: any) => Promise<{ status: 'done' | 'cancelled' }> },
 * }} deps
 * Phase 30: a native error also carries `help`, the camera-help key when the camera was the
 * cause (denied, missing, busy, poor light), so the screen can say what to fix.
 * @returns {Promise<{ kind: 'dev', started: any } | { kind: 'fallback', reason: 'missing' | 'error', help?: NonNullable<ReturnType<typeof cameraHelpKey>> } | { kind: 'cancelled' } | { kind: 'passed' } | { kind: 'failed', attemptsLeftToday: number }>}
 */
export async function runNativeFaceCheck({ start, finish, nativeModule }) {
  if (!nativeModule) return { kind: 'fallback', reason: 'missing' };
  const started = await start();
  if (started.provider === 'dev') return { kind: 'dev', started };
  let outcome;
  try {
    outcome = await nativeModule.start({ sessionId: started.sessionId, ...started.credentials });
  } catch (error) {
    const help = cameraHelpKey(error);
    return { kind: 'fallback', reason: 'error', ...(help ? { help } : {}) };
  }
  if (outcome.status === 'cancelled') return { kind: 'cancelled' };
  const result = await finish({ id: started.faceCheckId });
  return result.status === 'passed'
    ? { kind: 'passed' }
    : { kind: 'failed', attemptsLeftToday: result.attemptsLeftToday };
}

/**
 * "Finish your face check on the web": asks the server for the single-use link and opens it.
 * @param {{ webLink: () => Promise<{ url: string }>, openUrl: (url: string) => Promise<unknown> }} deps
 */
export async function openFaceCheckOnWeb({ webLink, openUrl }) {
  const { url } = await webLink();
  await openUrl(url);
  return url;
}

/**
 * Phase 30: what to tell someone whose camera did not work for the live check, as an i18n key
 * (`@vouch/i18n/face`), or null for any other error. Reads browser `getUserMedia` errors, the
 * AWS liveness component's error states and the native modules' codes; never shows raw text.
 * @param {unknown} error
 * Phase 32: also a phone held sideways, a slow connection, the AWS service failing and an
 * expired check session, so each gets its own plain message.
 * @returns {FaceHelpKey | null}
 */
export function cameraHelpKey(error) {
  const e =
    /** @type {{ name?: unknown, state?: unknown, code?: unknown, error?: unknown } | null} */ (
      error && typeof error === 'object' ? error : null
    );
  const inner = /** @type {{ name?: unknown } | null} */ (
    e?.error && typeof e.error === 'object' ? e.error : null
  );
  const names = [e?.name, e?.state, e?.code, inner?.name].filter((v) => typeof v === 'string');
  // Phase 32: an expired or unknown session (the AWS error names), before the generic states.
  for (const name of names)
    if (
      /SessionNotFound|ExpiredToken|TokenExpired|ValidationException|session_expired/i.test(
        String(name),
      )
    )
      return 'face.error.expired';
  for (const name of names) {
    if (/NotAllowed|Permission|Security|CAMERA_ACCESS|denied/i.test(String(name))) {
      return 'face.camera.denied';
    }
    if (
      /NotFound|NOT_FOUND|Overconstrained|DevicesNotFound|no_camera|NO_CAMERA/i.test(String(name))
    ) {
      return 'face.camera.none';
    }
    if (/NotReadable|TrackStart|AbortError|in_use|busy/i.test(String(name))) {
      return 'face.camera.busy';
    }
    if (/FRAMERATE|FACE_DISTANCE|LIGHT|FRESHNESS|MULTIPLE_FACES|low_light/i.test(String(name))) {
      return 'face.camera.light';
    }
    if (/MOBILE_LANDSCAPE/i.test(String(name))) return 'face.error.landscape';
    if (/CONNECTION_TIMEOUT|^TIMEOUT$|NetworkError|Failed to fetch/i.test(String(name)))
      return 'face.error.slow';
    if (
      /SERVER_ERROR|RUNTIME_ERROR|ServiceUnavailable|InternalServer|Throttling/i.test(String(name))
    )
      return 'face.error.service';
  }
  return null;
}

/**
 * @typedef {'face.camera.denied' | 'face.camera.none' | 'face.camera.busy' | 'face.camera.light'
 *   | 'face.error.landscape' | 'face.error.slow' | 'face.error.service' | 'face.error.expired'} FaceHelpKey
 */

/**
 * Phase 32 (ADR 0145): whether this browser can run the live face check (AWS liveness needs a
 * secure page, the camera API, WebAssembly and WebSockets). Returns null when it can, or the key
 * of a helpful message (open the latest Chrome, Safari or Firefox, or continue on a phone). In-app
 * browsers that hide the camera API land here too.
 * @param {any} [env]  `globalThis` in a browser; injectable for tests.
 * @returns {'face.unsupported' | null}
 */
export function faceCheckSupport(env = globalThis) {
  const ok =
    env?.isSecureContext !== false &&
    typeof env?.navigator?.mediaDevices?.getUserMedia === 'function' &&
    typeof env?.WebAssembly === 'object' &&
    typeof env?.WebAssembly?.instantiate === 'function' &&
    typeof env?.WebSocket === 'function';
  return ok ? null : 'face.unsupported';
}

/** Seconds before a new code may be asked for (the server's own limit is the real one). */
export const RESEND_SECONDS = 30;

/**
 * Phase 30: a countdown for "Send a new code in 30s". `restart()` after each send; `left` is 0
 * when a new code may be asked for.
 * @param {number} [seconds]
 */
export function useResendCountdown(seconds = RESEND_SECONDS) {
  const [until, setUntil] = useState(() => Date.now() + seconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (now >= until) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [now, until]);
  return {
    left: Math.max(0, Math.ceil((until - now) / 1000)),
    restart: () => {
      const at = Date.now();
      setNow(at);
      setUntil(at + seconds * 1000);
    },
  };
}
