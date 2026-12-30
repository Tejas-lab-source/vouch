// @ts-check
import { adminGetFaceSignupStatus } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { useQuery } from '@tanstack/react-query';

/** @typedef {'flag_off' | 'sms_off' | 'face_off' | 'app_version' | 'privacy_notice' | 'private_bucket'} Block */

/** Each block's explanation. */
const BLOCK_KEYS = new Map(
  Object.entries(
    /** @type {const} */ ({
      flag_off: 'admin.faceSignup.block.flagOff',
      sms_off: 'admin.faceSignup.block.smsOff',
      face_off: 'admin.faceSignup.block.faceOff',
      app_version: 'admin.faceSignup.block.appVersion',
      privacy_notice: 'admin.faceSignup.block.privacyNotice',
      private_bucket: 'admin.faceSignup.block.privateBucket',
    }),
  ),
);

/**
 * Phase 30 (ADR 0138, owner correction A1): whether new face sign-ups are available and, if not,
 * everything that blocks them. Turning the `auth.face_signup.v1` flag on is not enough: face
 * checks must be on, the minimum app version at least 1.1.0 and, while the phone step is required
 * (Phase 31, `FACE_SIGNUP_PHONE_REQUIRED`), SMS on. Existing face
 * accounts, pending accounts and reviews keep working whichever way this reads.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function FaceSignupStatus({ client }) {
  const status = useQuery({
    queryKey: ['admin', 'face-signup-status'],
    queryFn: () => adminGetFaceSignupStatus(client),
  });
  if (!status.data) return null;
  const {
    available,
    blocks,
    minAppVersion,
    phoneRequired = true,
  } = /** @type {{ available: boolean, blocks: Block[], minAppVersion: string, phoneRequired?: boolean }} */ (
    status.data
  );
  return (
    <div className="a-alert" role="status" aria-label={t('admin.faceSignup.title')}>
      <strong>
        {t('admin.faceSignup.title')}:{' '}
        {available ? t('admin.faceSignup.available') : t('admin.faceSignup.unavailable')}
      </strong>
      {/* Phase 31 (ADR 0144): whether the phone (SMS) step is part of the sign-up. */}
      <p>
        {phoneRequired
          ? t('admin.faceSignup.phoneRequired')
          : t('admin.faceSignup.phoneNotRequired')}
      </p>
      {blocks.length > 0 ? (
        <ul>
          {blocks.map((block) => (
            <li key={block}>
              {t(BLOCK_KEYS.get(block) ?? 'admin.faceSignup.block.flagOff', { minAppVersion })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
