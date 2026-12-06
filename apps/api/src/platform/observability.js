// @ts-check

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
  return scrubbed;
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
