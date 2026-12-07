// @ts-check

/**
 * Phase 20 (ADR 0081): the `profiles.coverFaceCheck` step. Is this profile photo the account's
 * own verified face? Looks the photo's face up in the face collection (the same provider and
 * the match threshold of the face check) and accepts only a hit that belongs to this account.
 * - No face template for the account: `no_template` (it has not completed the face check).
 * - The photo shows another face or none: `no_match`.
 * Fails closed: a provider error throws, so the chain fails and nothing is stored. Never logs
 * the photo key. Only a result word leaves this function.
 * @param {{ read: import('../ports.js').SafetyDeps['read'], face?: import('../ports.js').FaceVerification, media?: any, path2?: { matchSimilarity: number } }} deps
 */
export function coverFaceStep({ read, face, media, path2 }) {
  return {
    id: 'safety.coverFace',
    order: 10,
    /** @param {{ userId: string, photoKey: string }} input */
    run: async ({ userId, photoKey }) => {
      const templates = await read((stores) =>
        /** @type {any} */ (stores).path2.templatesOf(userId),
      );
      if (templates.length === 0) return { result: /** @type {const} */ ('no_template') };
      const bytes = await media?.readPhoto(photoKey);
      if (!bytes) return { result: /** @type {const} */ ('no_match') };
      if (!face) throw new Error('face provider is not configured');
      const hits = await face.searchFace(bytes, path2?.matchSimilarity ?? 95);
      return {
        result: hits.some((h) => h.externalId === userId)
          ? /** @type {const} */ ('match')
          : /** @type {const} */ ('no_match'),
      };
    },
  };
}
