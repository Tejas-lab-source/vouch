// @ts-check
import { Text, useTheme } from '@vouch/ui-native';
import { Pressable, View } from 'react-native';

/**
 * A radio list of campuses (Phase 26). Each row is at least the minimum touch target.
 * @param {{ campuses: { id: string, name: string }[], value: string | null, onChange: (id: string) => void, label: string }} props
 */
export function CampusChoices({ campuses, value, onChange, label }) {
  const { colors, minTouchTarget, radius, space } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[2] }}>
      {campuses.map((c) => {
        const selected = value === c.id;
        return (
          <Pressable
            key={c.id}
            accessibilityRole="radio"
            accessibilityLabel={c.name}
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(c.id)}
            style={{
              minHeight: minTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: space[3],
              borderRadius: radius.md,
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? colors.primary : colors.border,
            }}
          >
            <Text>{c.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
