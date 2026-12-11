// @ts-check
/**
 * Phase 18 (Radar, ADR 0070): the app asks for FOREGROUND location only. This check fails if the
 * resolved Expo config or any generated native manifest (ios/ Info.plist, android/ manifest)
 * asks for background or "always" location:
 * - iOS: NSLocationAlways*UsageDescription, UIBackgroundModes containing "location"
 * - Android: ACCESS_BACKGROUND_LOCATION, FOREGROUND_SERVICE_LOCATION
 * Run in CI with `pnpm --filter @vouch/mobile check:location`.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- walks this app's own native folders */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FORBIDDEN = [
  /NSLocationAlways/i,
  /NSLocationAlwaysAndWhenInUse/i,
  /ACCESS_BACKGROUND_LOCATION/,
  /FOREGROUND_SERVICE_LOCATION/,
];

/** True when a text mentions UIBackgroundModes with a "location" entry. @param {string} text */
export function hasBackgroundLocationMode(text) {
  const plist = /<key>UIBackgroundModes<\/key>\s*<array>([\s\S]*?)<\/array>/i.exec(text);
  if (plist && /<string>\s*location\s*<\/string>/i.test(plist[1] ?? '')) return true;
  const json = /"UIBackgroundModes"\s*:\s*\[([^\]]*)\]/i.exec(text);
  return Boolean(json && /"location"/i.test(json[1] ?? ''));
}

/**
 * Findings for one text.
 * @param {string} name @param {string} text
 * @returns {string[]}
 */
export function findProblems(name, text) {
  const found = FORBIDDEN.filter((re) => re.test(text)).map(
    (re) => `${name}: ${re.source} is not allowed (foreground location only)`,
  );
  if (hasBackgroundLocationMode(text)) {
    found.push(`${name}: UIBackgroundModes must not include "location"`);
  }
  return found;
}

/** @param {string} dir @returns {string[]} */
function nativeManifests(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'Pods' || entry === 'build') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...nativeManifests(path));
    else if (entry === 'Info.plist' || entry === 'AndroidManifest.xml') out.push(path);
  }
  return out;
}

async function main() {
  const root = new URL('..', import.meta.url).pathname;
  const problems = [];
  for (const variant of ['development', 'preview', 'production']) {
    process.env.APP_VARIANT = variant;
    process.env.VOUCH_API_URL ??= 'https://api.example.test';
    process.env.VOUCH_WEB_URL ??= 'https://app.example.test';
    process.env.TURNSTILE_SITE_KEY ??= 'check-only-placeholder';
    const config = (await import(`${pathToFileURL(join(root, 'app.config.js')).href}?v=${variant}`))
      .default;
    problems.push(...findProblems(`app.config.js (${variant})`, JSON.stringify(config)));
    const bg = JSON.stringify(config.expo.plugins).includes(
      '"isAndroidBackgroundLocationEnabled":true',
    );
    if (bg) problems.push(`app.config.js (${variant}): background location plugin option is on`);
    const ios = JSON.stringify(config.expo.plugins).includes(
      '"isIosBackgroundLocationEnabled":true',
    );
    if (ios) problems.push(`app.config.js (${variant}): iOS background location option is on`);
  }
  for (const folder of ['ios', 'android']) {
    try {
      for (const file of nativeManifests(join(root, folder))) {
        problems.push(...findProblems(file, readFileSync(file, 'utf8')));
      }
    } catch {
      // No generated native project here (managed workflow); the config check above is the gate.
    }
  }
  if (problems.length > 0) {
    process.stderr.write(`${problems.join('\n')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('Location permissions: foreground only.\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
