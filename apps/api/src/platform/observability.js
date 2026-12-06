// @ts-check
import { isRadarUrl, pathOf } from './radar-privacy.js';

/**
 * Starts OpenTelemetry tracing when an OTLP endpoint is configured; otherwise a no-op (spans
 * from the use-case pipeline then go to the no-op tracer). The deployed image starts Node with
 * `--import ./src/otel-preload.js`, which starts the SDK before any library is imported (so
 * ESM libraries are instrumented); this function then does nothing.
 * @param {{ endpoint?: string, serviceName: string }} options
 * @returns {Promise<() => Promise<void>>} Shutdown function.
 */
export async function startTracing({ endpoint, serviceName }) {
  if (!endpoint) return async () => {};
  // Started by src/otel-preload.js before any import (the deployed image): one SDK only. It
  // flushes on its own at shutdown.
  if (/** @type {any} */ (globalThis).__vouchOtelPreloaded) return async () => {};
  const [{ NodeSDK }, { getNodeAutoInstrumentations }, { OTLPTraceExporter }] = await Promise.all([
    import('@opentelemetry/sdk-node'),
    import('@opentelemetry/auto-instrumentations-node'),
    import('@opentelemetry/exporter-trace-otlp-http'),
  ]);
  const sdk = new NodeSDK({
    serviceName,
    traceExporter: new OTLPTraceExporter({
      url: `${endpoint.replace(/\/$/, '')}/v1/traces`,
      timeoutMillis: 5_000,
    }),
    instrumentations: [
      getNodeAutoInstrumentations({ '@opentelemetry/instrumentation-fs': { enabled: false } }),
    ],
    resourceDetectors: [],
  });
  sdk.start();
  return () => sdk.shutdown();
}

/** Keys whose values are a position (or the grid cell of one) and never leave the process. */
const POSITION_KEYS = new Set(['lat', 'lng', 'latitude', 'longitude', 'accuracym', 'cell']);

/**
 * Removes anything that could carry a position from an error event before it is sent to Sentry
 * (Phase 18, ADR 0070): the request body and query string are dropped whole, and any
 * position-named key anywhere else in the event is replaced.
 * @template T
 * @param {T} event
 * @returns {T}
 */
export function scrubErrorEvent(event) {
  /** @param {any} value @param {number} depth @returns {any} */
  const walk = (value, depth) => {
    if (depth > 8 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        POSITION_KEYS.has(key.toLowerCase()) ? '[redacted]' : walk(item, depth + 1),
      ]),
    );
  };
  /** @type {any} */
  const scrubbed = walk(event, 0);
  if (scrubbed?.request) {
    delete scrubbed.request.data;
    delete scrubbed.request.query_string;
    delete scrubbed.request.cookies;
  }
  if (isRadarEvent(scrubbed)) return /** @type {any} */ (scrubRadarEvent(scrubbed));
  return scrubbed;
}

/** @param {any} event */
function isRadarEvent(event) {
  const urls = [event?.request?.url, event?.transaction, event?.tags?.url];
  if (urls.some((u) => typeof u === 'string' && isRadarUrl(u.replace(/^[A-Z]+ /, '')))) return true;
  const crumbs = Array.isArray(event?.breadcrumbs) ? event.breadcrumbs : [];
  // The error handler reports a radar error under this fixed message.
  const values = event?.exception?.values ?? [];
  return (
    values.some((/** @type {any} */ v) => v?.value === 'radar request failed') ||
    crumbs.some((/** @type {any} */ b) => isRadarUrl(b?.data?.url))
  );
}

/**
 * A Radar event keeps only its error type, stack, route path and method: no body, query,
 * headers, cookies, extra data, breadcrumbs or message text (ADR 0070).
 * @param {any} event
 */
function scrubRadarEvent(event) {
  const values = (event.exception?.values ?? []).map((/** @type {any} */ v) => ({
    type: v.type,
    value: 'radar request failed',
    ...(v.stacktrace ? { stacktrace: v.stacktrace } : {}),
  }));
  const url = event.request?.url ? pathOf(event.request.url) : undefined;
  return {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    ...(values.length > 0 ? { exception: { values } } : { message: 'radar request failed' }),
    ...(url ? { request: { url, method: event.request?.method } } : {}),
    ...(typeof event.transaction === 'string'
      ? { transaction: pathOf(event.transaction.replace(/^[A-Z]+ /, '')) }
      : {}),
  };
}

/**
 * Drops every breadcrumb that touches a Radar route, and the query string of the others.
 * @param {any} breadcrumb
 */
export function scrubBreadcrumb(breadcrumb) {
  const data = breadcrumb?.data;
  const url = data?.url ?? data?.to ?? data?.from;
  if (isRadarUrl(url)) return null;
  if (typeof breadcrumb?.message === 'string' && /\/v1\/(me\/)?radar/.test(breadcrumb.message)) {
    return null;
  }
  return breadcrumb;
}

/**
 * Initialises Sentry when a DSN is configured. Returns a reporter for 5xx errors.
 * @param {{ dsn?: string, environment: string, release?: string }} options
 * @returns {Promise<{ report: (error: unknown) => void, flush: () => Promise<void> }>}
 */
export async function startErrorReporting({ dsn, environment, release }) {
  if (!dsn) return { report: () => {}, flush: async () => {} };
  const Sentry = await import('@sentry/node');
  Sentry.init({
    dsn,
    environment,
    release,
    tracesSampleRate: 0,
    beforeSend: (event) => scrubErrorEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  });
  return {
    report: (error) => {
      Sentry.captureException(error);
    },
    flush: async () => {
      await Sentry.flush(2_000);
    },
  };
}
