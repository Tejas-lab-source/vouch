// @ts-check
import Constants from 'expo-constants';

/** expo-constants' default export (typed as the module namespace under nodenext). */
const expo =
  /** @type {{ expoConfig?: { version?: string, extra?: Record<string, unknown> } | null }} */ (
    /** @type {any} */ (Constants).default ?? Constants
  );

/** The app version and the API URL (`extra.apiUrl`, per build profile in app.config.js). */
export const APP_VERSION = expo.expoConfig?.version ?? '1.0.0';
export const API_URL = /** @type {string} */ (
  expo.expoConfig?.extra?.apiUrl ?? 'http://localhost:3000'
);

/** Crash reporting (Phase 15): off without a DSN (`extra.sentryDsn`, from EAS env). */
export const SENTRY_DSN = /** @type {string | null} */ (expo.expoConfig?.extra?.sentryDsn ?? null);
/** The build profile: development, preview (staging) or production (app.config.js). */
export const VARIANT = /** @type {'development' | 'preview' | 'production'} */ (
  expo.expoConfig?.extra?.variant ?? 'development'
);

/** The web app (Phase 15A): the public grievance form opens there (`extra.webUrl`). */
export const WEB_URL = /** @type {string} */ (
  expo.expoConfig?.extra?.webUrl ?? 'http://localhost:5173'
);

/** The grievance officer's address (DPDP); a placeholder until the owner provides it (Phase 15). */
export const GRIEVANCE_EMAIL =
  /** @type {string | undefined} */ (expo.expoConfig?.extra?.grievanceEmail) ??
  'grievance@vouch.example';

/**
 * Cloudflare Turnstile (public site key, `extra.turnstileSiteKey` from TURNSTILE_SITE_KEY at build
 * time). Unset in development, where the API accepts the `dev` token.
 */
export const TURNSTILE_SITE_KEY = /** @type {string | null} */ (
  expo.expoConfig?.extra?.turnstileSiteKey ?? null
);
