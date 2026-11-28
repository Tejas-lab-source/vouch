// @ts-check
import { gradYearChoices } from '@vouch/features-core';
import { Text, useTheme } from '@vouch/ui-native';
import { Pressable, View } from 'react-native';

/**
 * Graduation-year choice as a row of pill buttons (no native picker dependency). Each is a
 * radio button for screen readers.
 * @param {{ label: string, value: number, onChange: (year: number) => void }} props
 */
export function YearPicker({ label, value, onChange }) {
  const { colors, space, radius, minTouchTarget } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ marginBottom: space[4] }}
    >
      <Text style={{ marginBottom: space[2] }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {gradYearChoices().map((year) => {
          const selected = year === value;
          return (
            <Pressable
              key={year}
              accessibilityRole="radio"
              accessibilityLabel={String(year)}
              accessibilityState={{ selected }}
              onPress={() => onChange(year)}
              style={{
                minHeight: minTouchTarget,
                minWidth: minTouchTarget,
                paddingHorizontal: space[3],
                justifyContent: 'center',
                borderRadius: radius.chip,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ color: selected ? colors.onPrimary : colors.text }}>{year}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
