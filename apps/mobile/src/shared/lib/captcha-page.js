// @ts-check

/** Cloudflare's Turnstile script (explicit rendering: the page decides when to render). */
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

/**
 * The page the captcha web view loads. It renders one Turnstile widget and posts each outcome to
 * the app as JSON: `{ type: 'token', token }`, `{ type: 'error', code }`, or `{ type: 'interactive' }`
 * when Cloudflare needs a click (the app then shows the view).
 * @param {string} siteKey
 * @returns {string}
 */
export function captchaPage(siteKey) {
  // JSON.stringify quotes the key; `<` is escaped so the value can never close the script tag.
  const key = JSON.stringify(siteKey).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;padding:0;background:transparent;display:flex;justify-content:center}</style>
<script>
function post(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
window.vouchStart = function () {
  window.turnstile.render('#widget', {
    sitekey: ${key},
    appearance: 'interaction-only',
    callback: function (token) { post({ type: 'token', token: token }); },
    'error-callback': function (code) { post({ type: 'error', code: String(code) }); },
    'expired-callback': function () { post({ type: 'error', code: 'expired' }); },
    'timeout-callback': function () { post({ type: 'error', code: 'timeout' }); },
    'before-interactive-callback': function () { post({ type: 'interactive' }); }
  });
};
</script>
<script src="${TURNSTILE_SCRIPT}?render=explicit&onload=vouchStart" async defer
  onerror="post({ type: 'error', code: 'script' })"></script>
</head>
<body><div id="widget"></div></body>
</html>`;
}

/**
 * Reads one message from the page.
 * @param {string} data
 * @returns {{ type: 'token', token: string } | { type: 'error', code: string } | { type: 'interactive' } | null}
 */
export function parseCaptchaMessage(data) {
  try {
    const message = JSON.parse(data);
    if (message?.type === 'token' && typeof message.token === 'string' && message.token) {
      return { type: 'token', token: message.token };
    }
    if (message?.type === 'error') return { type: 'error', code: String(message.code ?? '') };
    if (message?.type === 'interactive') return { type: 'interactive' };
  } catch {
    // not ours
  }
  return null;
}
