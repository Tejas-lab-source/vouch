// @ts-check
/**
 * Builds the landing page for one environment (Phase 15; design update): fills in the deployed
 * URLs and the grievance address, refuses to leave a placeholder behind, and takes the brand
 * from @vouch/ui-tokens (colours, the wordmark) so it changes in one place. The fonts
 * (EB Garamond and Inter, WOFF2) and the illustrations are copied next to the page: no request
 * leaves the site.
 *
 *   SITE_URL=https://example.app WEB_URL=https://app.example.app \
 *   GRIEVANCE_EMAIL=grievance@example.app node scripts/landing-build.js
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cssVariables, wordmark } from '../packages/ui-tokens/src/index.js';

/** The self-hosted font files the page uses (from @fontsource, via @vouch/ui-web). */
export const FONT_FILES = Object.freeze([
  'eb-garamond/files/eb-garamond-latin-400-normal.woff2',
  'eb-garamond/files/eb-garamond-latin-600-normal.woff2',
  'inter/files/inter-latin-400-normal.woff2',
  'inter/files/inter-latin-500-normal.woff2',
  'inter/files/inter-latin-600-normal.woff2',
  'inter/files/inter-latin-700-normal.woff2',
]);

/** The illustrations (apps/landing/art, WebP): the hero for wide and tall screens and the sections. */
export const ART_FILES = Object.freeze([
  'hero-wide.webp',
  'hero-tall.webp',
  'chai.webp',
  'fest.webp',
  'hangout.webp',
  'safety.webp',
]);

/** The link preview image (1200 x 630), drawn from the brand (packages/ui-web/assets). */
export const OG_IMAGE = 'og.png';

/** The gradient the logo's loop is painted with (one id per document; identical copies). */
function loopGradient() {
  const { x1, x2, from, to } = wordmark.gradient;
  return `<defs><linearGradient id="vouch-loop" x1="${x1}" x2="${x2}" y1="0" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`;
}

/** The browser tab icon: the logo's loop on a dark navy tile. */
export function faviconSvg() {
  const [x, y, w, h] = wordmark.markViewBox.split(' ').map(Number);
  const side = Math.max(Number(w), Number(h)) + 90;
  const left = Number(x) - (side - Number(w)) / 2;
  const top = Number(y) - (side - Number(h)) / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${side} ${side}">`,
    loopGradient(),
    `<rect x="${left}" y="${top}" width="${side}" height="${side}" rx="${side * 0.22}" fill="#05081F"/>`,
    `<path fill="url(#vouch-loop)" fill-rule="evenodd" d="${wordmark.loop}"/>`,
    '</svg>',
  ].join('');
}

/**
 * robots.txt and sitemap.xml for the one public page.
 * @param {string} siteUrl
 */
export function crawlerFiles(siteUrl) {
  const origin = new URL(siteUrl).origin;
  return {
    'robots.txt': `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`,
    'sitemap.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      `  <url><loc>${origin}/</loc></url>`,
      '</urlset>',
      '',
    ].join('\n'),
  };
}

/** `@font-face` rules for the copied files. */
function fontFaces() {
  return FONT_FILES.map((file) => {
    const name = file.slice(file.lastIndexOf('/') + 1);
    const garamond = name.startsWith('eb-garamond-');
    const weight = name.split('-').at(garamond ? 3 : 2);
    const familyName = garamond ? 'EB Garamond' : 'Inter';
    return `@font-face { font-family: '${familyName}'; font-style: normal; font-weight: ${weight}; font-display: swap; src: url(/fonts/${name}) format('woff2'); }`;
  }).join('\n');
}

/** The logo as inline SVG (letters in the theme's text colour, the loop in its gradient). */
function wordmarkSvg() {
  return [
    `<svg class="wordmark" viewBox="${wordmark.viewBox}" role="img" aria-label="Vouch">`,
    loopGradient(),
    `<path class="wordmark__letters" fill-rule="evenodd" d="${wordmark.letters}"/>`,
    `<path fill="url(#vouch-loop)" fill-rule="evenodd" d="${wordmark.loop}"/>`,
    '</svg>',
  ].join('');
}

/**
 * @param {string} html
 * @param {Record<string, string | undefined>} values
 */
export function renderLanding(html, values) {
  const known = new Map(
    Object.entries({
      TOKENS_CSS: `${cssVariables()}\n${fontFaces()}`,
      WORDMARK: wordmarkSvg(),
      ...values,
    }),
  );
  const out = html.replace(/\{\{([A-Z_]+)\}\}/g, (_match, name) => {
    const value = known.get(name);
    if (!value) throw new Error(`${name} is required`);
    return name.endsWith('_URL') ? new URL(value).origin : value;
  });
  return out;
}

/**
 * Writes `index.html`, the fonts and the art into `dist`.
 * @param {string} dist  An absolute folder.
 * @param {Record<string, string | undefined>} values
 */
export async function buildLanding(dist, values) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const require = createRequire(join(root, 'packages/ui-web/package.json'));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- apps/landing, fixed
  const html = await readFile(join(root, 'apps/landing/index.html'), 'utf8');
  for (const folder of ['fonts', 'art']) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build folder given
    await mkdir(join(dist, folder), { recursive: true });
  }
  for (const file of FONT_FILES) {
    const from = join(
      dirname(require.resolve(`@fontsource/${file.split('/')[0]}/package.json`)),
      file.slice(file.indexOf('/') + 1),
    );
    await copyFile(from, join(dist, 'fonts', file.slice(file.lastIndexOf('/') + 1)));
  }
  for (const file of ART_FILES) {
    await copyFile(join(root, 'apps/landing/art', file), join(dist, 'art', file));
  }
  await copyFile(join(root, 'packages/ui-web/assets', OG_IMAGE), join(dist, OG_IMAGE));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build folder given
  await writeFile(join(dist, 'favicon.svg'), faviconSvg());
  for (const [name, body] of Object.entries(crawlerFiles(String(values.SITE_URL)))) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed names in dist
    await writeFile(join(dist, name), body);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the build folder given
  await writeFile(join(dist, 'index.html'), renderLanding(html, values));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = fileURLToPath(new URL('../apps/landing/dist/', import.meta.url));
  await buildLanding(dist, {
    SITE_URL: process.env.SITE_URL,
    WEB_URL: process.env.WEB_URL,
    GRIEVANCE_EMAIL: process.env.GRIEVANCE_EMAIL,
  });
  process.stdout.write(
    'wrote apps/landing/dist: index.html, fonts/, art/, og.png, favicon.svg, robots.txt, sitemap.xml\n',
  );
}
