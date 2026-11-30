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
  verifyPhone,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/** The verification status query key (Phase 15A, Path 2). */
export const VERIFICATION_KEY = /** @type {const} */ (['vouch', 'verification']);

/**
 * The next Path 2 step from the server's status, so web and mobile show the same order.
 * @param {{ phoneVerified: boolean, referencePhoto: boolean, faceCheck: string, idCard: string } | undefined} status
 * @returns {'loading' | 'phone' | 'reference' | 'face' | 'id' | 'waiting' | 'rejected' | 'done'}
 */
export function nextVerificationStep(status) {
  if (!status) return 'loading';
  if (status.idCard === 'approved') return 'done';
  if (status.idCard === 'pending') return 'waiting';
  if (!status.phoneVerified) return 'phone';
  if (!status.referencePhoto) return 'reference';
  if (status.faceCheck !== 'passed') return status.idCard === 'rejected' ? 'rejected' : 'face';
  return 'id';
}

/**
 * Uploads a file to a presigned target. `body` is a Blob (web) or file URI fetch (mobile).
 * @param {{ url: string, headers: Record<string, string> }} target @param {Blob} body
 * @param {typeof fetch} [fetchImpl]
 */
export async function putToTarget(target, body, fetchImpl = globalThis.fetch.bind(globalThis)) {
  const response = await fetchImpl(target.url, { method: 'PUT', headers: target.headers, body });
  if (!response.ok) throw new Error(`upload failed (${response.status})`);
}

/** @typedef {{ type: string, size: number }} FileLike */
const asImageFile = (/** @type {FileLike} */ f) => ({
  contentType: /** @type {'image/jpeg' | 'image/png' | 'image/webp'} */ (f.type),
  sizeBytes: f.size,
});

/** Path 2 steps as hooks. Every step refreshes the status, which drives the screen. */
export function useVerification() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: VERIFICATION_KEY });
  const status = useQuery({
    queryKey: VERIFICATION_KEY,
    queryFn: () => getVerificationStatus(client),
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
      /** @param {Blob & FileLike} file */
      mutationFn: async (file) => {
        const created = await createReferencePhotoUpload(client, {
          body: { photo: asImageFile(file) },
        });
        await putToTarget(created.photo, file);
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
    uploadId: useMutation({
      /** @param {{ front: Blob & FileLike, back: Blob & FileLike }} files */
      mutationFn: async ({ front, back }) => {
        const created = await createIdDocumentUploads(client, {
          body: { front: asImageFile(front), back: asImageFile(back) },
        });
        await putToTarget(created.front, front);
        await putToTarget(created.back, back);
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
 * @returns {Promise<{ kind: 'dev', started: any } | { kind: 'fallback', reason: 'missing' | 'error' } | { kind: 'cancelled' } | { kind: 'passed' } | { kind: 'failed', attemptsLeftToday: number }>}
 */
export async function runNativeFaceCheck({ start, finish, nativeModule }) {
  if (!nativeModule) return { kind: 'fallback', reason: 'missing' };
  const started = await start();
  if (started.provider === 'dev') return { kind: 'dev', started };
  let outcome;
  try {
    outcome = await nativeModule.start({ sessionId: started.sessionId, ...started.credentials });
  } catch {
    return { kind: 'fallback', reason: 'error' };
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
