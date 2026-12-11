// @ts-check
import { TURNSTILE_SITE_KEY } from '../config/index.js';

/**
 * The captcha token for `POST /v1/auth/otp` and the public forms.
 *
 * Without a site key (development) the development verifier accepts any token, so this returns
 * `dev`. With one, a request is queued for `<CaptchaHost>` (mounted once at the app root), which
 * runs Cloudflare Turnstile in a small web view and settles the request with its token. The
 * widget only shows itself when Cloudflare asks for a click (`interaction-only`).
 */

/** How long one check may take before it fails. */
export const CAPTCHA_TIMEOUT_MS = 60_000;

/**
 * @typedef {object} CaptchaRequest
 * @property {number} id
 * @property {string} siteKey
 * @property {(token: string) => void} resolve
 * @property {(error: Error) => void} reject
 */

/** @type {CaptchaRequest | null} */
let current = null;
let nextId = 1;
/** @type {Set<(request: CaptchaRequest | null) => void>} */
const listeners = new Set();

/** @param {CaptchaRequest | null} request */
function publish(request) {
  current = request;
  for (const listener of listeners) listener(request);
}

/**
 * Subscribes the host to the pending request (null when none). Calls back at once with the
 * current one. @param {(request: CaptchaRequest | null) => void} listener
 */
export function subscribeCaptcha(listener) {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Builds the check: a requester for the given site key (tests pass their own key and timeout).
 * @param {{ siteKey: string | null, timeoutMs?: number }} options
 * @returns {() => Promise<string>}
 */
export function createCaptcha({ siteKey, timeoutMs = CAPTCHA_TIMEOUT_MS }) {
  return () => {
    if (!siteKey) return Promise.resolve('dev');
    // One check at a time: a newer request replaces an unanswered one, which fails.
    current?.reject(new Error('captcha replaced by a newer request'));
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(
        () => settle(() => reject(new Error('captcha timed out'))),
        timeoutMs,
      );
      /** @param {() => void} done */
      const settle = (done) => {
        clearTimeout(timer);
        if (current?.id === id) publish(null);
        done();
      };
      publish({
        id,
        siteKey,
        resolve: (token) => settle(() => resolve(token)),
        reject: (error) => settle(() => reject(error)),
      });
    });
  };
}

export const captchaToken = createCaptcha({ siteKey: TURNSTILE_SITE_KEY });
