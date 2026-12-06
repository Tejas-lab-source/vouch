// @ts-check

/**
 * Phase 18 (ADR 0070): a position never leaves the request that carried it. For every Radar
 * route the request body, query string and validation-error input values are dropped from logs,
 * Sentry events and breadcrumbs entirely. This does not depend on recognising what a latitude
 * or longitude looks like: the whole route is treated as sensitive.
 *
 * Radar routes: `/v1/radar/*`, `/v1/me/radar-settings` and `/v1/me/radar/*`.
 */
const RADAR_URL = /^\/v1\/(?:me\/)?radar(?:[/?#-]|$)/;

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
  const safe = new Error('radar request failed');
  safe.name = typeof error?.name === 'string' ? error.name : 'Error';
  if (typeof error?.stack === 'string') {
    safe.stack = `${safe.name}: radar request failed\n${error.stack.split('\n').slice(1).join('\n')}`;
  }
  return safe;
}
