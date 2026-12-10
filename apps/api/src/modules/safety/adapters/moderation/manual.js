// @ts-check

/**
 * `MODERATION_PROVIDER=manual`: no automatic image moderation is configured yet (the owner adds
 * AWS Rekognition later). Every photo goes to the human review queue; nothing is approved
 * without a moderator. Allowed in production (unlike `dev`, which approves everything).
 * @returns {import('../../ports.js').ModerationProvider}
 */
export function createManualModeration() {
  return {
    name: 'manual',
    inspect: async () => ({
      labels: [],
      faces: [],
      review: 'no automatic moderation is configured: a moderator checks every photo',
    }),
  };
}
