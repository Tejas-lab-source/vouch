// @ts-check
import { useFlags, useMyProfile } from '@vouch/features-core';
import { PendingLocked } from '../features/profile-status/ProfileStatus.jsx';
import { NotFoundPage } from '../pages/not-found/NotFoundPage.jsx';

/** Phase 24 (D6): tabs a pending profile cannot use yet (the server refuses them as well). */
export const PENDING_LOCKED_TABS = new Set(['search', 'radar']);

/**
 * Renders one `home.tabs` item. A tab whose feature flag is off is not in the tab bar and is
 * treated as missing here. With `onboarding.v2`, a pending profile sees a "finish your
 * profile" notice in place of the tabs it cannot use yet.
 * @param {{ item: { id: string, component?: any, props?: Record<string, unknown> } }} props
 */
export function HomeTab({ item }) {
  const flags = useFlags();
  const profile = useMyProfile();
  const Component = item.component;
  const pending =
    flags['onboarding.v2'] === true && profile.data?.profileState?.status === 'pending';
  if (pending && PENDING_LOCKED_TABS.has(item.id)) return <PendingLocked />;
  return Component ? <Component {...(item.props ?? {})} /> : <NotFoundPage />;
}
