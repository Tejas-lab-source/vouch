// @ts-check
import { ServiceError } from '@vouch/contracts';

const DAY_MS = 24 * 3600 * 1000;

/**
 * The service-wide daily SMS budget (Phase 15A, ADR 0039; Phase 30 owner fix 2), shared by the
 * Path 2 phone step and the phone-first sign-up so both behave the same way:
 * - `take()` counts one code against SMS_DAILY_CAP before it is sent and fails closed (an
 *   attacker cannot run up the bill). At the cap it sets `vouch_sms_cap_reached` to 1 (the
 *   Grafana alert) and refuses with TEMPORARILY_UNAVAILABLE.
 * - `sent()` sets the gauge back to 0 after a code was sent successfully.
 * @param {{ rateLimiter: any, limits: { smsDailyCap: number }, logger?: any, metrics?: any }} deps
 */
export function makeSmsBudget(deps) {
  /** @param {0 | 1} value */
  const gauge = (value) =>
    deps.metrics?.setGauge(
      'vouch_sms_cap_reached',
      'Phase 15A: 1 while SMS_DAILY_CAP is refusing phone codes (fails closed), else 0.',
      {},
      value,
    );
  return {
    /** Counts one code against the daily cap; refuses (and raises the alert) at the cap. */
    async take() {
      await deps.rateLimiter
        .hit([{ key: 'identity:sms:all', max: deps.limits.smsDailyCap, windowMs: DAY_MS }], {
          failClosed: true,
        })
        .catch((/** @type {any} */ err) => {
          if (err?.code === 'RATE_LIMITED') {
            deps.logger?.warn({ cap: deps.limits.smsDailyCap }, 'SMS daily cap reached');
            gauge(1);
            throw new ServiceError('TEMPORARILY_UNAVAILABLE', {
              message: 'Phone codes are paused for today. Try again tomorrow.',
            });
          }
          throw err;
        });
    },
    /** A code was sent: the cap is not refusing (clears the alert). */
    sent() {
      gauge(0);
    },
  };
}
