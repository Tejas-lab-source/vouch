// @ts-check
import { eventually } from '../../platform/helpers.js';
import { startBackend } from '../phase10/harness.js';

export const WAIT_MS = 45_000;

/**
 * A backend with the profile privacy flag OFF at sign-up (people are created public) and a
 * helper that turns it ON afterwards, like an owner switching `profile.privacy.v1` on.
 * @param {Record<string, string>} [env]
 */
export async function startPrivacyBackend(env = {}) {
  const h = await startBackend({ PROFILE_PRIVACY_SIGNED_URL_TTL_SECONDS: '60', ...env });
  const flagOn = async (/** @type {boolean} */ on = true) => {
    await h.infra.admin`INSERT INTO platform.feature_flags (key, enabled, rules)
      VALUES ('profile.privacy.v1', ${on}, '[]')
      ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`;
    await h.app.platform.flags.invalidate();
  };

  /** @param {string} token @param {unknown} body */
  const putPrivacy = (token, body) => h.call('PUT', '/v1/me/profile-privacy', { token, body });
  /** @param {string} token */
  const getPrivacy = (token) => h.call('GET', '/v1/me/profile-privacy', { token });

  /**
   * Makes the account's photos pass the cover check: the dev face collection learns each
   * stored photo and the account gets a face template.
   * @param {{ id: string }} user
   * @param {{ onlyFirst?: boolean }} [options]
   */
  async function verifyFace(user, options = {}) {
    const rows = await h.infra.admin`SELECT id, key_1080 FROM profiles.photos
      WHERE user_id = ${user.id} AND status = 'approved' ORDER BY position`;
    const use = options.onlyFirst ? rows.slice(0, 1) : rows;
    let first = true;
    for (const row of use) {
      const bytes = await h.storage.read(row.key_1080, 10 * 1024 * 1024);
      const { faceId } = await h.face.indexFace(bytes, user.id);
      if (first) {
        await h.infra.admin`INSERT INTO safety.face_templates (face_id, user_id, created_at)
          VALUES (${faceId}, ${user.id}, now()) ON CONFLICT DO NOTHING`;
        first = false;
      }
    }
  }

  /**
   * A signed-up, complete profile (public while the flag was off).
   * @param {{ name?: string, gender?: number, interestedIn?: number[] }} [details]
   */
  async function completeUser(details = {}, keepFlagOff = false) {
    // Created while the flag is off, so the person is public (the migrated state); then the
    // flag goes back on unless the test wants it off.
    await flagOn(false);
    const user = await h.signUp();
    await h.completeProfile(user, details);
    if (keepFlagOff !== true) await flagOn(true);
    return user;
  }

  /** @param {string} id */
  const photosOf = (id) =>
    h.infra.admin`SELECT id, position, key_1080, key_400, location, target_location, face_match
      FROM profiles.photos WHERE user_id = ${id} AND status = 'approved' ORDER BY position`;

  return { ...h, flagOn, putPrivacy, getPrivacy, verifyFace, completeUser, photosOf, eventually };
}
