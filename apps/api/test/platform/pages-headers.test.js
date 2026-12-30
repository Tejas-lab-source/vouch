// @ts-check
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import {
  ART_FILES,
  buildLanding,
  faviconSvg,
  FONT_FILES,
  renderLanding,
} from '../../../../scripts/landing-build.js';
import { pagesHeaders } from '../../../../scripts/pages-headers.js';

/** @param {string} file */
const csp = (file) =>
  new Map(
    (file.split('\n').find((l) => l.includes('Content-Security-Policy')) ?? '')
      .replace(/^\s*Content-Security-Policy:\s*/, '')
      .split('; ')
      .map((d) => [d.split(' ')[0], d.split(' ').slice(1)]),
  );

describe('Cloudflare Pages headers (Phase 15)', () => {
  it('web: the API (HTTPS and WSS), uploads, CDN images, Turnstile, Sentry and the live face check; nothing else', () => {
    const file = pagesHeaders({
      app: 'web',
      api: 'https://api.example.app/ignored/path',
      cdn: 'https://cdn.example.app',
      upload: 'https://acc.r2.cloudflarestorage.com',
      sentry: 'https://o1.ingest.sentry.io',
    });
    const policy = csp(file);
    expect(policy.get('connect-src')).toEqual([
      "'self'",
      'https://api.example.app',
      'wss://api.example.app',
      'https://acc.r2.cloudflarestorage.com',
      'https://o1.ingest.sentry.io',
      // Phase 32: the face model and WASM files, and the ap-south-1 video stream.
      'https://cdn.liveness.rekognition.amazonaws.com',
      'wss://streaming-rekognition.ap-south-1.amazonaws.com',
    ]);
    expect(policy.get('script-src')).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
      'https://challenges.cloudflare.com',
    ]);
    expect(policy.get('img-src')).toContain('https://cdn.example.app');
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(file).toContain('Strict-Transport-Security: max-age=31536000');
    expect(file).toMatch(/\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
    expect(file).not.toContain('X-Robots-Tag');
    // Radar asks for location and the live face check for the camera, on this site only.
    expect(file).toContain(
      'Permissions-Policy: camera=(self), microphone=(), geolocation=(self), payment=()',
    );
  });

  it('web: no wildcard, no unsafe-eval, and the face region follows --face-region', () => {
    const file = pagesHeaders({
      app: 'web',
      api: 'https://api.example.app',
      faceRegion: 'eu-west-1',
    });
    const policy = csp(file);
    expect(file).not.toContain('*.');
    expect(file).not.toContain("'unsafe-eval'");
    expect(policy.get('connect-src')).toContain(
      'wss://streaming-rekognition.eu-west-1.amazonaws.com',
    );
    expect(() =>
      pagesHeaders({ app: 'web', api: 'https://api.example.app', faceRegion: 'evil.com/x' }),
    ).toThrow(/face-region/);
  });

  it('admin: no Turnstile, no socket, no uploads, and not indexed', () => {
    const file = pagesHeaders({
      app: 'admin',
      api: 'https://api.example.app',
      upload: 'https://acc.r2.cloudflarestorage.com',
    });
    const policy = csp(file);
    expect(policy.get('connect-src')).toEqual(["'self'", 'https://api.example.app']);
    expect(policy.get('script-src')).toEqual(["'self'"]);
    expect(policy.get('frame-src')).toEqual(["'none'"]);
    expect(file).toContain('X-Robots-Tag: noindex, nofollow');
    expect(file).toContain('geolocation=()');
    // Phase 32: the camera and the face check are for the web app only.
    expect(file).toContain('camera=()');
    expect(file).not.toContain('liveness');
    expect(file).not.toContain('wasm-unsafe-eval');
  });

  it('refuses a non-HTTPS origin', () => {
    expect(() => pagesHeaders({ app: 'web', api: 'http://api.example.app' })).toThrow(/https/);
  });

  it('landing: no scripts at all', () => {
    const policy = csp(pagesHeaders({ app: 'landing' }));
    expect(policy.get('default-src')).toEqual(["'none'"]);
    expect(policy.has('script-src')).toBe(false);
    // The self-hosted fonts (design update); nothing from another origin.
    expect(policy.get('font-src')).toEqual(["'self'"]);
  });

  it('landing page: every placeholder is filled with the deployed origins, or the build fails', async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file
    const html = await readFile(
      new URL('../../../../apps/landing/index.html', import.meta.url),
      'utf8',
    );
    const out = renderLanding(html, {
      SITE_URL: 'https://example.app/',
      WEB_URL: 'https://app.example.app',
      GRIEVANCE_EMAIL: 'grievance@example.app',
    });
    expect(out).not.toMatch(/\{\{/);
    expect(out).toContain('href="https://app.example.app/privacy"');
    // Google Play's account-deletion link points here.
    expect(out).toContain('id="delete-account"');
    expect(out).toContain('href="https://app.example.app/settings"');
    expect(out).toContain('content="https://example.app/og.png"');
    expect(out).not.toMatch(/<script/i);
    expect(out).toContain('rel="icon" type="image/svg+xml" href="/favicon.svg"');
    // No link to a page that does not exist yet (the terms come after legal review).
    expect(out).not.toContain('/terms"');
    // The brand comes from @vouch/ui-tokens: colours, self-hosted fonts and the wordmark.
    expect(out).toContain('--color-primary: #7B2433;');
    expect(out).toContain('src: url(/fonts/eb-garamond-latin-600-normal.woff2)');
    expect(out).toContain('aria-label="Vouch"');
    expect(out).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
    expect(() => renderLanding(html, { SITE_URL: 'https://example.app' })).toThrow(/WEB_URL/);
  });

  it('the web and staff tab icons match the landing build (the logo loop)', async () => {
    for (const app of ['web', 'admin']) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- two fixed files
      const file = await readFile(
        new URL(`../../../../apps/${app}/public/favicon.svg`, import.meta.url),
        'utf8',
      );
      expect(file.trim()).toBe(faviconSvg());
    }
  });

  it('landing build: copies the fonts and the art next to the page', async () => {
    const { mkdtemp, readdir, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dist = await mkdtemp(join(tmpdir(), 'landing-'));
    try {
      await buildLanding(dist, {
        SITE_URL: 'https://example.app',
        WEB_URL: 'https://app.example.app',
        GRIEVANCE_EMAIL: 'grievance@example.app',
      });
      expect((await readdir(join(dist, 'fonts'))).sort()).toEqual(
        FONT_FILES.map((f) => f.slice(f.lastIndexOf('/') + 1)).sort(),
      );
      expect((await readdir(join(dist, 'art'))).sort()).toEqual([...ART_FILES].sort());
      // The link preview, the tab icon and the crawler files sit next to the page.
      const top = await readdir(dist);
      expect(top).toEqual(
        expect.arrayContaining(['og.png', 'favicon.svg', 'robots.txt', 'sitemap.xml']),
      );
      const { readFile: read } = await import('node:fs/promises');
      expect(await read(join(dist, 'robots.txt'), 'utf8')).toContain(
        'Sitemap: https://example.app/sitemap.xml',
      );
      expect(await read(join(dist, 'sitemap.xml'), 'utf8')).toContain(
        '<loc>https://example.app/</loc>',
      );
    } finally {
      await rm(dist, { recursive: true, force: true });
    }
  });
});
