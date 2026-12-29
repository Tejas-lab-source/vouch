// @ts-check
import { useFlags, useSlotItems } from '@vouch/features-core';
import {
  PendingLocked,
  usePendingProfile,
  StudentOnly,
} from '../../features/profile-status/ProfileStatus.jsx';
import { View } from 'react-native';

/** Renders the `home.tabs` item "radar" (Phase 18; registered while the radar.v1 flag is on). */
export default function Tab() {
  const item = useSlotItems('home.tabs').find((entry) => entry.id === 'radar');
  const Component = item?.component;
  const flags = useFlags();
  const pending = usePendingProfile();
  // Phase 24 (D6): a pending profile cannot use this tab yet (the server refuses it too).
  if (flags['onboarding.v2'] === true && pending) return <PendingLocked />;
  return (
    <StudentOnly>
      <View style={{ flex: 1, backgroundColor: 'transparent' }}>
        {Component ? <Component {...(item?.props ?? {})} /> : null}
      </View>
    </StudentOnly>
  );
}
