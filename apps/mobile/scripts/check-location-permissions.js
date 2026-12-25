// @ts-check
/**
 * Phase 29 (Radar 2.0, ADR 0133): background location is allowed for Radar only, and only as
 * intended. This check fails the build unless, in every app variant:
 * - the expo-location plugin turns on exactly iOS background location, Android background
 *   location and the Android foreground service (the visible "Radar is on" notification);
 * - both permission texts are present, name Radar, and never promise an exact location; the
 *   "always" text says how to stop (turn Radar off);
 * and, in any generated native project (managed builds have none):
 * - iOS: a "location" background mode comes with NSLocationAlwaysAndWhenInUseUsageDescription;
 * - Android: ACCESS_BACKGROUND_LOCATION comes with FOREGROUND_SERVICE_LOCATION.
 * (Phase 18 forbade background location outright; owner decision D8 of Phase 29 replaced that.)
 * Run in CI with `pnpm --filter @vouch/mobile check:location`.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- walks this app's own native folders */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The plugin options that must be set, exactly. */
export const INTENDED = Object.freeze({
  isIosBackgroundLocationEnabled: true,
  isAndroidBackgroundLocationEnabled: true,
  isAndroidForegroundServiceEnabled: true,
});

/** True when a text mentions UIBackgroundModes with a "location" entry. @param {string} text */
export function hasBackgroundLocationMode(text) {
  const plist = /<key>UIBackgroundModes<\/key>\s*<array>([\s\S]*?)<\/array>/i.exec(text);
  if (plist && /<string>\s*location\s*<\/string>/i.test(plist[1] ?? '')) return true;
  const json = /"UIBackgroundModes"\s*:\s*\[([^\]]*)\]/i.exec(text);
  return Boolean(json && /"location"/i.test(json[1] ?? ''));
}

/**
 * Findings for one generated native manifest (Info.plist or AndroidManifest.xml).
 * @param {string} name @param {string} text
 * @returns {string[]}
 */
export function findProblems(name, text) {
  /** @type {string[]} */
  const found = [];
  if (
    hasBackgroundLocationMode(text) &&
    !/NSLocationAlwaysAndWhenInUseUsageDescription/.test(text)
  ) {
    found.push(`${name}: background location without the "always" purpose text`);
  }
  if (/ACCESS_BACKGROUND_LOCATION/.test(text) && !/FOREGROUND_SERVICE_LOCATION/.test(text)) {
    found.push(`${name}: background location without the location foreground service`);
  }
  return found;
}

/**
 * Findings for the resolved Expo config of one variant.
 * @param {string} name @param {any} config
 * @returns {string[]}
 */
export function checkConfig(name, config) {
  const plugins = /** @type {unknown[]} */ (config?.expo?.plugins ?? []);
  const entry = plugins.find((p) => Array.isArray(p) && p[0] === 'expo-location');
  if (!Array.isArray(entry)) return [`${name}: the expo-location plugin is missing`];
  const options = entry[1] ?? {};
  const option = new Map(Object.entries(options));
  /** @type {string[]} */
  const found = [];
  for (const [key, value] of Object.entries(INTENDED)) {
    if (option.get(key) !== value) found.push(`${name}: ${key} must be ${value}`);
  }
  for (const key of ['locationWhenInUsePermission', 'locationAlwaysAndWhenInUsePermission']) {
    const text = option.get(key);
    if (typeof text !== 'string' || !/Radar/.test(text)) {
      found.push(`${name}: ${key} must explain Radar`);
    } else if (/\bexact location\b/i.test(text) && !/never shows your exact location/i.test(text)) {
      found.push(`${name}: ${key} must not promise an exact location`);
    }
  }
  if (!/turn Radar off/i.test(String(options.locationAlwaysAndWhenInUsePermission ?? ''))) {
    found.push(`${name}: locationAlwaysAndWhenInUsePermission must say how to turn Radar off`);
  }
  if (options.locationAlwaysPermission !== undefined) {
    found.push(`${name}: locationAlwaysPermission is not used (always-and-when-in-use only)`);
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
    problems.push(...checkConfig(`app.config.js (${variant})`, config));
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
  process.stdout.write('Location permissions: Radar background location exactly as intended.\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
