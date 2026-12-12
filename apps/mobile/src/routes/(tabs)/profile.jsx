// @ts-check
import { useSlotItems } from '@vouch/features-core';
import { View } from 'react-native';

/** Renders the `home.tabs` item "profile" (registered in src/app/features.js). */
export default function Tab() {
  const item = useSlotItems('home.tabs').find((entry) => entry.id === 'profile');
  const Component = item?.component;
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      {Component ? <Component {...(item?.props ?? {})} /> : null}
    </View>
  );
}
