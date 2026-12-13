// @ts-check
import { FairyLights, Text, useTheme, Wordmark } from '@vouch/ui-native';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * The top of a tab screen: the status-bar inset with a string of fairy lights (the landing
 * page's campus at night), then the wordmark or a title, and an optional action on the right
 * (for example Settings). `below` sits under that row (Phase 26: the "Your College" chip).
 * @param {{ title?: string, brand?: boolean, right?: import('react').ReactNode, below?: import('react').ReactNode }} props
 */
export function ScreenHeader({ title, brand = false, right = null, below = null }) {
  const { space } = useTheme();
  const insets = useSafeAreaInsets();
  const row = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: insets.top + space[7],
        paddingHorizontal: space[4],
        paddingBottom: space[2],
        minHeight: 80 + insets.top,
        backgroundColor: 'transparent',
      }}
    >
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: insets.top, left: 0, right: 0, height: 56 }}
      >
        <FairyLights height={56} />
      </View>
      {brand ? <Wordmark height={22} /> : <Text variant="h1">{title}</Text>}
      {right}
    </View>
  );
  if (!below) return row;
  return (
    <View>
      {row}
      <View style={{ paddingHorizontal: space[4], paddingBottom: space[2] }}>{below}</View>
    </View>
  );
}
