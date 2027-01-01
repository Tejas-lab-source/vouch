// @ts-check
import { sharedLabel, sharedThings, useMyProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/**
 * Phase 33 (Stage 5): one or two things you both have, from what their card shows you (never a
 * hidden or private field). Shown at the top of the chat.
 * @param {{ user: import('@vouch/features-core').ProfileCard | null }} props
 */
export function SharedThings({ user }) {
  const me = useMyProfile();
  const shared = sharedThings(me.data, user);
  if (shared.length === 0) return null;
  return (
    <p className="w-shared">
      <strong>{t('simple.shared.title')}: </strong>
      {shared.map(sharedLabel).join(' · ')}
    </p>
  );
}
