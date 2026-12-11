// @ts-check
import { TURNSTILE_SITE_KEY } from '../config/index.js';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT_MS = 60_000;

/**
 * @typedef {{
 *   render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined,
 *   remove: (id: string) => void,
 * }} Turnstile
 */

/** @type {Promise<Turnstile> | null} */
let loading = null;

/** @returns {Turnstile | undefined} */
function loaded() {
  return /** @type {any} */ (window).turnstile;
}

/**
 * Loads Cloudflare's Turnstile script once. The page's Content Security Policy allows
 * challenges.cloudflare.com for scripts and frames (scripts/pages-headers.js).
 * @returns {Promise<Turnstile>}
 */
function loadTurnstile() {
  const ready = loaded();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const turnstile = loaded();
      if (turnstile) resolve(turnstile);
      else reject(new Error('Turnstile did not start'));
    };
    script.onerror = () => reject(new Error('Turnstile could not load'));
    document.head.append(script);
  }).catch((error) => {
    loading = null; // try again on the next call
    throw error;
  });
  return loading;
}

/**
 * A one-time Turnstile token for the routes that need one (`POST /v1/auth/otp`, the grievance
 * form, club access). Each call renders a fresh widget that stays hidden unless Cloudflare asks
 * the person to click, then removes it. Without a site key (development), the token is `dev`,
 * which only the development verifier accepts; production requires `CAPTCHA_PROVIDER=turnstile`.
 * @returns {Promise<string>}
 */
export async function captchaToken() {
  if (!TURNSTILE_SITE_KEY) return 'dev';
  const turnstile = await loadTurnstile();
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.bottom = '16px';
  host.style.left = '50%';
  host.style.transform = 'translateX(-50%)';
  host.style.zIndex = '1000';
  document.body.append(host);
  /** @type {string | undefined} */
  let widgetId;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Turnstile timed out')), TIMEOUT_MS);
      widgetId = turnstile.render(host, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only',
        callback: (/** @type {string} */ token) => resolve(token),
        'error-callback': () => reject(new Error('Turnstile check failed')),
        'expired-callback': () => reject(new Error('Turnstile token expired')),
        'timeout-callback': () => reject(new Error('Turnstile check timed out')),
      });
    });
  } finally {
    clearTimeout(timer);
    if (widgetId !== undefined) turnstile.remove(widgetId);
    host.remove();
  }
}
