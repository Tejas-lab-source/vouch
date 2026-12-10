// @ts-check
import { ServiceError } from '@vouch/contracts';

/**
 * `SMS_PROVIDER=off`: no SMS service is configured yet (the owner adds MSG91 later). Phone
 * codes answer FEATURE_DISABLED. Only ID-card (Path 2) accounts use them, and that sign-up must
 * be off too (env contract: ID_CARD_FALLBACK=false).
 * @returns {import('../../ports.js').SmsSender}
 */
export function createOffSms() {
  return {
    name: 'off',
    async sendOtp() {
      throw new ServiceError('FEATURE_DISABLED', {
        message: 'Phone verification is not available yet.',
      });
    },
  };
}
