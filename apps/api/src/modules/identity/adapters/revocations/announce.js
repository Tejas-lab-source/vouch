// @ts-check
import { markFamiliesRevoked } from '../../../../platform/session-liveness.js';
import { publicRevokeReason } from '../../domain/session.js';

/**
 * Announces committed revocations (ADR 0031): Redis markers first (every process refuses the
 * session at once), then the sockets of those sign-ins are told why and disconnected.
 * @param {{ redis: import('ioredis').Redis, sockets?: { revokeFamilies: (familyIds: readonly string[], reason: any) => void } | null, logger?: import('pino').Logger }} options
 * @returns {import('../../ports.js').Revocations}
 */
export function createRevocations({ redis, sockets, logger }) {
  return {
    async announce(familyIds, reason) {
      if (familyIds.length === 0) return;
      const shown = publicRevokeReason(reason);
      await markFamiliesRevoked(redis, familyIds, shown, logger);
      try {
        sockets?.revokeFamilies(familyIds, shown);
      } catch (err) {
        logger?.warn({ err }, 'revoked sockets not kicked');
      }
    },
  };
}
