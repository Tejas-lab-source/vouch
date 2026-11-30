// @ts-check

/**
 * An Indian mobile number in E.164 (`+91` and 10 digits starting 6–9), or null. Mirrors
 * `normaliseIndianMobile` in `@vouch/domain`, so the client refuses what the server would.
 * @param {string} input
 * @returns {string | null}
 */
export function normaliseIndianMobile(input) {
  let digits = String(input).replace(/[\s\-().]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

/** The last four digits for display. @param {string} e164 */
export const maskPhone = (e164) => `+91 ••••• •${e164.slice(-4)}`;
