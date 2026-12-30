// @ts-check
/**
 * Writes Cloudflare Pages' `_headers` file into a built app (Phase 15): a strict Content
 * Security Policy built from the deployed origins, plus HSTS and the usual hardening headers,
 * and long caching for hashed assets. Run by the deploy workflow after `vite build`:
 *
 *   node scripts/pages-headers.js apps/web/dist --app web --api https://api.example.app \
 *     --cdn https://cdn.example.app --upload https://<account>.r2.cloudflarestorage.com \
 *     --sentry https://o0.ingest.sentry.io
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const TURNSTILE = 'https://challenges.cloudflare.com';
/**
 * Phase 32 (ADR 0145): the AWS Face Liveness check in the web app (`@aws-amplify/ui-react-liveness`
 * 3.7). It fetches the BlazeFace face model and the TensorFlow.js WASM binaries from this CDN
 * (`blazefaceFaceDetection.mjs`: DEFAULT_BLAZEFACE_URL, DEFAULT_TFJS_WASM_URL) and streams the
 * video over a WebSocket to `streaming-rekognition.<region>.amazonaws.com` (the Rekognition
 * streaming client's endpoint rules). Compiling the WASM needs 'wasm-unsafe-eval' (not
 * 'unsafe-eval'). Threads are never used: the site is not cross-origin isolated, so no workers.
 */
const LIVENESS_CDN = 'https://cdn.liveness.rekognition.amazonaws.com';
const FACE_REGION = 'ap-south-1';

/** @param {string} region */
function livenessStream(region) {
  // An AWS region: letters-…-digit, e.g. ap-south-1 or us-gov-west-1 (checked part by part).
  const parts = region.split('-');
  const ok =
    parts.length >= 3 &&
    parts.length <= 4 &&
    /^[a-z]{2}$/.test(parts[0]) &&
    parts.slice(1, -1).every((p) => /^[a-z]+$/.test(p)) &&
    /^\d$/.test(parts.at(-1) ?? '');
  if (!ok) throw new Error(`bad --face-region: ${region}`);
  return `wss://streaming-rekognition.${region}.amazonaws.com`;
}

/** @param {string | undefined} value @param {string} name */
function origin(value, name) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error(`${name} must be https: ${value}`);
  return url.origin;
}

/**
 * @param {{ app: 'web' | 'admin' | 'landing', api?: string, cdn?: string, upload?: string, sentry?: string, faceRegion?: string }} options
 *   `faceRegion`: the AWS region of the face checks (FACE_AWS_REGION), default ap-south-1.
 * @returns {string} the `_headers` file
 */
export function pagesHeaders({ app, api, cdn, upload, sentry, faceRegion = FACE_REGION }) {
  if (app === 'landing') return landingHeaders();
  if (!api) throw new Error('--api is required');
  const apiOrigin = /** @type {string} */ (origin(api, '--api'));
  const socket = apiOrigin.replace(/^https:/, 'wss:');
  const cdnOrigin = origin(cdn, '--cdn');
  const uploadOrigin = origin(upload, '--upload');
  const sentryOrigin = origin(sentry, '--sentry');
  const web = app === 'web';
  const connect = ["'self'", apiOrigin, ...(web ? [socket] : [])];
  if (uploadOrigin && web) connect.push(uploadOrigin);
  if (sentryOrigin) connect.push(sentryOrigin);
  // The live face check (web only): the model and WASM files, and the video stream.
  if (web) connect.push(LIVENESS_CDN, livenessStream(faceRegion));
  const images = ["'self'", 'data:', 'blob:', ...(cdnOrigin ? [cdnOrigin] : [])];
  const csp = [
    "default-src 'self'",
    `script-src 'self'${web ? ` 'wasm-unsafe-eval' ${TURNSTILE}` : ''}`,
    `frame-src ${web ? TURNSTILE : "'none'"}`,
    `connect-src ${connect.join(' ')}`,
    `img-src ${images.join(' ')}`,
    // React style attributes (layout values) need inline styles; scripts never run inline.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
  const lines = [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    // Radar (web only) asks for the location while its screen is open, and the live face check
    // (web only, Phase 32) for the camera on this site; the microphone is never used.
    `  Permissions-Policy: camera=${web ? '(self)' : '()'}, microphone=(), geolocation=${web ? '(self)' : '()'}, payment=()`,
    '  Cross-Origin-Opener-Policy: same-origin',
    ...(web ? [] : ['  X-Robots-Tag: noindex, nofollow']),
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/index.html',
    '  Cache-Control: no-cache',
    '',
  ];
  return lines.join('\n');
}

/** The landing page: static HTML with an inline stylesheet and no scripts at all. */
function landingHeaders() {
  const csp = [
    "default-src 'none'",
    "img-src 'self' data:",
    "font-src 'self'",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  return [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      app: { type: 'string' },
      api: { type: 'string' },
      cdn: { type: 'string' },
      upload: { type: 'string' },
      sentry: { type: 'string' },
      'face-region': { type: 'string' },
    },
  });
  const [dist] = positionals;
  const app = values.app;
  if (
    !dist ||
    (app !== 'web' && app !== 'admin' && app !== 'landing') ||
    (app !== 'landing' && !values.api)
  ) {
    process.stderr.write(
      'usage: node scripts/pages-headers.js <dist> --app web|admin|landing --api <https origin> ' +
        '[--cdn <origin>] [--upload <origin>] [--sentry <origin>] [--face-region <aws region>]\n',
    );
    process.exitCode = 1;
  } else {
    const file = join(dist, '_headers');
    const { 'face-region': faceRegion, ...rest } = values;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build folder given
    await writeFile(file, pagesHeaders({ ...rest, app, ...(faceRegion ? { faceRegion } : {}) }));
    process.stdout.write(`wrote ${file}\n`);
  }
}
