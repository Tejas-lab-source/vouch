// @ts-check

const MSG91_OTP_URL = 'https://control.msg91.com/api/v5/flow';
const TIMEOUT_MS = 5_000;

/**
 * Phone codes through MSG91's Flow API (ADR 0039), with the owner's TRAI DLT registration:
 * the Principal Entity id, the approved template id and sender header. No SDK: one `fetch`.
 * The template has one variable, `{#var#}` → `otp`. The auth key is a secret in Render env.
 * @param {{ authKey: string, templateId: string, entityId: string, senderId?: string, endpoint?: string, fetchImpl?: typeof fetch }} options
 * @returns {import('../../ports.js').SmsSender}
 */
export function createMsg91Sms({
  authKey,
  templateId,
  entityId,
  senderId,
  endpoint = MSG91_OTP_URL,
  fetchImpl = fetch,
}) {
  return {
    name: 'msg91',
    async sendOtp({ to, code }) {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          template_id: templateId,
          DLT_TE_ID: templateId,
          PE_ID: entityId,
          ...(senderId ? { sender: senderId } : {}),
          short_url: '0',
          recipients: [{ mobiles: to.replace(/^\+/, ''), otp: code }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`MSG91 returned ${response.status}`);
      const body = /** @type {any} */ (await response.json().catch(() => ({})));
      if (body?.type === 'error') throw new Error('MSG91 refused the message');
    },
  };
}
