// @ts-check
import { useSlotItems } from '@vouch/features-core';
import { View } from 'react-native';

/** Renders the `home.tabs` item "feed" (Phase 15B; registered while the club.feed flag is on). */
export default function Tab() {
  const item = useSlotItems('home.tabs').find((entry) => entry.id === 'feed');
  const Component = item?.component;
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      {Component ? <Component {...(item?.props ?? {})} /> : null}
    </View>
  );
}
