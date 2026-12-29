// @ts-check
import { t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { Pressable, View } from 'react-native';

/**
 * The college list for a Path 2 sign-up, as radio rows.
 * @param {{ colleges: { id: string, name: string }[], value: string, onChange: (id: string) => void }} props
 */
export function CollegePicker({ colleges, value, onChange }) {
  const { colors, space, minTouchTarget } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('auth.idCard.college')}
      style={{ marginBottom: space[4] }}
    >
      <Text style={{ marginBottom: space[2] }}>{t('auth.idCard.college')}</Text>
      {colleges.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="radio"
          accessibilityLabel={c.name}
          accessibilityState={{ selected: c.id === value }}
          onPress={() => onChange(c.id)}
          style={{
            minHeight: minTouchTarget,
            justifyContent: 'center',
            borderBottomWidth: 1,
            borderBottomColor: colors.borderSubtle,
          }}
        >
          <Text style={{ color: c.id === value ? colors.primaryText : colors.text }}>
            {c.id === value ? '● ' : '○ '}
            {c.name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
