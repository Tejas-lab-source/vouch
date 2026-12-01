// @ts-check
import { useSlotItems } from '@vouch/features-core';
import { useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/** Renders the `home.tabs` item "feed" (Phase 15B; registered while the club.feed flag is on). */
export default function Tab() {
  const item = useSlotItems('home.tabs').find((entry) => entry.id === 'feed');
  const { colors } = useTheme();
  const Component = item?.component;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {Component ? <Component {...(item?.props ?? {})} /> : null}
    </View>
  );
}
