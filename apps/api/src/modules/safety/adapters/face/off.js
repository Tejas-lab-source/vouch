// @ts-check
import { ServiceError } from '@vouch/contracts';

/**
 * `FACE_PROVIDER=off`: no face service is configured yet (the owner adds AWS later). Every
 * face check answers FEATURE_DISABLED, so nothing is ever approved without one; the ID-card
 * sign-up that needs it must be off too (env contract: ID_CARD_FALLBACK=false). Deleting a face
 * is a no-op, because none can have been stored.
 * @returns {import('../../ports.js').FaceVerification}
 */
export function createOffFaceVerification() {
  const disabled = async () => {
    throw new ServiceError('FEATURE_DISABLED', {
      message: 'Face checks are not available yet.',
    });
  };
  return {
    name: 'off',
    createLivenessSession: disabled,
    getLivenessResult: disabled,
    compareFaces: disabled,
    searchFace: disabled,
    indexFace: disabled,
    detectAge: disabled,
    deleteFace: async () => {},
    clientCredentials: disabled,
  };
}
