// @ts-check
import { createHash, randomUUID } from 'node:crypto';

import { DEV_MINOR_FACE, DEV_NO_AGE_FACE, DEV_OTHER_FACE } from '../../domain/face.js';

export { DEV_MINOR_FACE, DEV_NO_AGE_FACE, DEV_OTHER_FACE };

/**
 * The development `FaceVerification` (ADR 0032): deterministic, no network, no AWS account.
 * - A liveness session passes unless it was simulated as a spoof.
 * - The liveness "reference image" is the image passed to `simulate` (the client's dev
 *   button sends the user's own reference photo), so the 1:1 match succeeds.
 * - Two images are the same face when their bytes match, unless one contains
 *   `DEV_OTHER_FACE`.
 * - Age (Phase 30): 25–32, unless the image contains `DEV_MINOR_FACE` (14–17) or
 *   `DEV_NO_AGE_FACE` (no estimate).
 * - The collection is in memory, per process.
 * Refused in production by the env contract.
 * @returns {import('../../ports.js').FaceVerification & { simulate: (sessionId: string, result: { spoof?: boolean, image?: Buffer }) => void }}
 */
export function createDevFaceVerification() {
  /** @type {Map<string, { spoof: boolean, image: Buffer | null, at: number }>} */
  const sessions = new Map();
  /** @type {Map<string, { externalId: string, digest: string }>} */
  const faces = new Map();
  /** Phase 30: the age markers are not part of the face. @param {Buffer} image */
  const face = (image) => {
    for (const marker of [DEV_MINOR_FACE, DEV_NO_AGE_FACE]) {
      const at = image.indexOf(marker);
      if (at >= 0)
        return Buffer.concat([image.subarray(0, at), image.subarray(at + marker.length)]);
    }
    return image;
  };
  const digest = (/** @type {Buffer} */ image) =>
    image.includes(DEV_OTHER_FACE)
      ? `other:${createHash('sha256').update(image).digest('hex')}`
      : createHash('sha256').update(face(image)).digest('hex');

  return {
    name: 'dev',
    async createLivenessSession() {
      const sessionId = `dev-${randomUUID()}`;
      sessions.set(sessionId, { spoof: false, image: null, at: Date.now() });
      return { sessionId };
    },
    simulate(sessionId, { spoof = false, image }) {
      const session = sessions.get(sessionId);
      if (session) Object.assign(session, { spoof, image: image ?? null });
    },
    async getLivenessResult(sessionId) {
      const session = sessions.get(sessionId);
      if (!session) return { status: 'EXPIRED', confidence: 0, referenceImage: null };
      sessions.delete(sessionId); // a result is read once
      if (session.spoof)
        return { status: 'SUCCEEDED', confidence: 12, referenceImage: session.image };
      return { status: 'SUCCEEDED', confidence: 99.2, referenceImage: session.image };
    },
    async detectAge(image) {
      if (image.includes(DEV_NO_AGE_FACE)) return null;
      if (image.includes(DEV_MINOR_FACE)) return { ageLow: 14, ageHigh: 17 };
      return { ageLow: 25, ageHigh: 32 };
    },
    async compareFaces(source, target) {
      return { similarity: digest(source) === digest(target) ? 99.5 : 3 };
    },
    async searchFace(image, threshold) {
      const d = digest(image);
      return [...faces.entries()]
        .filter(([, f]) => f.digest === d && 99.5 >= threshold)
        .map(([faceId, f]) => ({ faceId, externalId: f.externalId, similarity: 99.5 }));
    },
    async indexFace(image, externalId) {
      const faceId = `dev-face-${randomUUID()}`;
      faces.set(faceId, { externalId, digest: digest(image) });
      return { faceId };
    },
    async deleteFace(faceId) {
      faces.delete(faceId);
    },
    async clientCredentials() {
      // Not real credentials: the dev client never calls AWS.
      return {
        region: 'dev',
        accessKeyId: 'DEV',
        secretAccessKey: 'DEV',
        sessionToken: 'DEV',
        expiration: new Date(Date.now() + 15 * 60_000).toISOString(),
      };
    },
  };
}
