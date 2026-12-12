// @ts-check
import { useSlotItems } from '@vouch/features-core';
import { View } from 'react-native';

/** Renders the `home.tabs` item "chats" (registered in src/app/features.js). */
export default function Tab() {
  const item = useSlotItems('home.tabs').find((entry) => entry.id === 'chats');
  const Component = item?.component;
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      {Component ? <Component {...(item?.props ?? {})} /> : null}
    </View>
  );
}
