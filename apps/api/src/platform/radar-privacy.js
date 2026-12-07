// @ts-check

/**
 * Phase 18 (ADR 0070): a position never leaves the request that carried it. For every Radar
 * route the request body, query string and validation-error input values are dropped from logs,
 * Sentry events and breadcrumbs entirely. This does not depend on recognising what a latitude
 * or longitude looks like: the whole route is treated as sensitive.
 *
 * Radar routes: `/v1/radar/*`, `/v1/me/radar-settings` and `/v1/me/radar/*`.
 *
 * Phase 19 (ADR 0072): the same treatment for Gossip, where the request body is the post text
 * and the account behind it is the secret: `/v1/gossip/*`, `/v1/me/gossip-settings`,
 * `/v1/me/gossip/*` and the staff routes `/v1/admin/gossip/*`. Phase 21 (ADR 0092) adds People
 * Search: `/v1/search/*`, `/v1/me/search-settings` and `/v1/admin/search/*`. No request log line, no body, no
 * Phase 23 (ADR 0107) adds Events: `/v1/events*`, `/v1/me/host*`, `/v1/me/event-settings` and
 * `/v1/admin/events/*` (a private venue's address travels on these routes).
 * No request log line, no body, no
 * validation-error values, no error message in logs or Sentry. (The function names keep their
 * Phase 18 spelling so every existing call site covers Gossip without change.)
 */
const RADAR_URL =
  /^\/v1\/(?:(?:me\/)?(?:radar|gossip)|admin\/gossip|search|me\/search|admin\/search|events|me\/host|me\/event-settings|admin\/events)(?:[/?#-]|$)/;

/** @param {unknown} url @returns {boolean} */
export function isRadarUrl(url) {
  return typeof url === 'string' && RADAR_URL.test(pathOf(url));
}

/** The path of a URL (absolute or relative) with no query string or fragment. @param {string} url */
export function pathOf(url) {
  let path = url;
  const scheme = path.indexOf('://');
  if (scheme !== -1) {
    const slash = path.indexOf('/', scheme + 3);
    path = slash === -1 ? '/' : path.slice(slash);
  }
  const cut = path.search(/[?#]/);
  return cut === -1 ? path : path.slice(0, cut);
}

/**
 * An error safe to log or report from a Radar route: its type and stack, never its message
 * (a message can quote the input).
 * @param {any} error @returns {Error}
 */
export function radarSafeError(error) {
  // A response that does not match its schema says where (schema paths and codes only, never a
  // value), so a bug can be found without logging what the person sent or received.
  const issues = Array.isArray(error?.cause?.issues)
    ? error.cause.issues
        .slice(0, 5)
        .map((/** @type {any} */ i) => `${(i?.path ?? []).join('.')}:${String(i?.code ?? '')}`)
        .join(', ')
    : '';
  const safe = new Error(issues ? `radar request failed (${issues})` : 'radar request failed');
  safe.name = typeof error?.name === 'string' ? error.name : 'Error';
  if (typeof error?.stack === 'string') {
    safe.stack = `${safe.name}: ${safe.message}\n${error.stack.split('\n').slice(1).join('\n')}`;
  }
  return safe;
}
