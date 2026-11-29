// @ts-check
import { requireOptionalNativeModule } from 'expo';

/**
 * The native Face Liveness module, or null when this build has none (Expo Go, the web export,
 * an older build, or a load failure). Callers then use the web fallback link.
 * @returns {null | { start: (input: { sessionId: string, region: string, accessKeyId: string, secretAccessKey: string, sessionToken: string, expiration: string }) => Promise<{ status: 'done' | 'cancelled' }> }}
 */
export function loadFaceLiveness() {
  try {
    return /** @type {any} */ (requireOptionalNativeModule('FaceLiveness'));
  } catch {
    return null;
  }
}
