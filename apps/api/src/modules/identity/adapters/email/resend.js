// @ts-check

const RESEND_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 5_000;

/**
 * Sends sign-in codes through Resend's HTTP API (no SDK).
 * @param {{ apiKey: string, from: string, fetchImpl?: typeof fetch }} options
 * @returns {import('../../ports.js').EmailProvider}
 */
export function createResendEmailProvider({ apiKey, from, fetchImpl = fetch }) {
  return {
    async sendOtp({ to, code }) {
      const response = await fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [to],
          subject: `${code} is your Vouch code`,
          text: `Your Vouch sign-in code is ${code}. It expires in 10 minutes. If you did not ask for it, ignore this email.`,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Resend returned ${response.status}`);
    },
    async sendLoginAlert({ to, platform, at, notMeUrl }) {
      const response = await fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [to],
          subject: 'New sign-in to your Vouch account',
          text: loginAlertText({ platform, at, notMeUrl }),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Resend returned ${response.status}`);
    },
    // Phase 15A (ADR 0037): grievance acknowledgements and outcomes.
    async sendNotice({ to, subject, text }) {
      const response = await fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Resend returned ${response.status}`);
    },
  };
}

/**
 * The login-alert email body (no device fingerprint beyond the platform; never the IP).
 * @param {{ platform: string, at: Date, notMeUrl: string }} alert
 */
export function loginAlertText({ platform, at, notMeUrl }) {
  return [
    `Your Vouch account was just signed in on a new ${platform} device (${at.toUTCString()}).`,
    'Only one device can be signed in at a time, so any other device was signed out.',
    '',
    `If this wasn't you, sign out everywhere now: ${notMeUrl}`,
    'The link works once and expires in 24 hours. Then sign in again with your email.',
  ].join('\n');
}
