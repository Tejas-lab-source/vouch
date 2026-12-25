// @ts-check
/**
 * Expo app config (Phase 15; replaces app.json). One config, three build profiles chosen by
 * APP_VARIANT, which eas.json sets per profile:
 * - development: a local API, the dev client.
 * - preview: staging (internal testing track and TestFlight), `staging` channel.
 * - production: production, `production` channel.
 *
 * The API URL and the Sentry DSN come from EAS environment variables (`VOUCH_API_URL`,
 * `SENTRY_DSN`, public values) so they are never hard-coded for an environment. Secrets for
 * source-map upload (`SENTRY_AUTH_TOKEN`) are EAS secrets and never reach the app bundle.
 */

/** @typedef {'development' | 'preview' | 'production'} Variant */

/** @type {Variant} */
const variant = /** @type {Variant} */ (
  ['preview', 'production'].includes(String(process.env.APP_VARIANT))
    ? process.env.APP_VARIANT
    : 'development'
);

const NAMES = new Map([
  ['development', { suffix: '.dev', name: 'Vouch (dev)' }],
  ['preview', { suffix: '.staging', name: 'Vouch (staging)' }],
  ['production', { suffix: '', name: 'Vouch' }],
]);
const naming = NAMES.get(variant) ?? { suffix: '.dev', name: 'Vouch (dev)' };

/** The API for this build; development defaults to the local API. */
const apiUrl =
  process.env.VOUCH_API_URL ?? (variant === 'development' ? 'http://localhost:3000' : undefined);
if (!apiUrl) throw new Error(`VOUCH_API_URL is required for the ${variant} build`);
if (variant !== 'development' && !apiUrl.startsWith('https://')) {
  throw new Error('VOUCH_API_URL must be https for store builds');
}

/** Turnstile's public site key: the production and staging APIs refuse the `dev` token. */
const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY;
if (variant !== 'development' && !turnstileSiteKey) {
  throw new Error(`TURNSTILE_SITE_KEY is required for the ${variant} build`);
}
/** The web app's origin: the Turnstile page runs on it, a hostname the widget allows. */
if (variant !== 'development' && !process.env.VOUCH_WEB_URL?.startsWith('https://')) {
  throw new Error(`VOUCH_WEB_URL (https) is required for the ${variant} build`);
}

const bundleId = `app.vouch.mobile${naming.suffix}`;

export default {
  expo: {
    name: naming.name,
    slug: 'vouch',
    scheme: variant === 'production' ? 'vouch' : `vouch${naming.suffix.replace('.', '-')}`,
    version: '1.0.0',
    orientation: 'portrait',
    // Phase 28 (D1): the solid burgundy loop on paper (rendered from @vouch/ui-tokens).
    icon: './assets/icon.png',
    // Phase 28 (D4): light and dark follow the system unless Settings → Appearance overrides it.
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: bundleId,
      supportsTablet: false,
      config: { usesNonExemptEncryption: false },
    },
    android: { package: bundleId },
    plugins: [
      ['expo-router', { root: './src/routes' }],
      'expo-secure-store',
      'expo-notifications',
      // Phase 29 (Radar 2.0, ADR 0133, owner decisions D3 and D8): background location only so
      // that Radar keeps the person visible with the app closed, for at most 12 hours, with the
      // Android "Radar is on" notification. `scripts/check-location-permissions.js` fails the
      // build unless these are exactly the settings and the texts say how to turn Radar off.
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Vouch uses your location while Radar is on, to show students around you as rough distance bands. It never shows your exact location.',
          locationAlwaysAndWhenInUsePermission:
            'With Radar on, Vouch keeps showing you to students around you as a rough distance band even when the app is closed, for up to 12 hours. Turn Radar off at any time to stop.',
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission: 'Vouch uses the photos you choose for your profile.',
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
      [
        'expo-splash-screen',
        {
          // Paper (the light theme's background, @vouch/ui-tokens); dark devices use the dark one.
          backgroundColor: '#FAF7F2',
          dark: { backgroundColor: '#141011' },
          imageWidth: 120,
        },
      ],
      // Uploads source maps during EAS builds when SENTRY_AUTH_TOKEN is set (an EAS secret).
      [
        '@sentry/react-native/expo',
        {
          organization: process.env.SENTRY_ORG,
          project: process.env.SENTRY_PROJECT_MOBILE ?? 'vouch-mobile',
        },
      ],
    ],
    experiments: { typedRoutes: false },
    extra: {
      apiUrl,
      variant,
      ...(process.env.SENTRY_DSN ? { sentryDsn: process.env.SENTRY_DSN } : {}),
      ...(process.env.GRIEVANCE_EMAIL ? { grievanceEmail: process.env.GRIEVANCE_EMAIL } : {}),
      // Phase 15A: the web app, for the public grievance form (VOUCH_WEB_URL per build).
      ...(process.env.VOUCH_WEB_URL ? { webUrl: process.env.VOUCH_WEB_URL } : {}),
      ...(turnstileSiteKey ? { turnstileSiteKey } : {}),
      ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
    },
    ...(process.env.EAS_OWNER ? { owner: process.env.EAS_OWNER } : {}),
  },
};
