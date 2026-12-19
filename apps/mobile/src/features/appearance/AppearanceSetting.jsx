// @ts-check
import { t } from '@vouch/i18n';
import {
  setThemePreference,
  Text,
  THEME_PREFERENCES,
  useTheme,
  useThemePreference,
} from '@vouch/ui-native';
import { Pressable, View } from 'react-native';

/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const LABELS = new Map([
  ['system', 'settings.appearance.system'],
  ['light', 'settings.appearance.light'],
  ['dark', 'settings.appearance.dark'],
]);

/**
 * Phase 28 (D4): Appearance — System, Light or Dark. Saved on this device only; System follows
 * the device setting.
 */
export function AppearanceSetting() {
  const value = useThemePreference();
  const { colors, space, radius, minTouchTarget } = useTheme();
  return (
    <View style={{ gap: space[2] }} accessibilityRole="radiogroup">
      <Text variant="label">{t('settings.appearance.theme')}</Text>
      {THEME_PREFERENCES.map((option) => {
        const selected = value === option;
        const label = t(/** @type {import('@vouch/i18n').MessageKey} */ (LABELS.get(option)));
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected }}
            onPress={() => setThemePreference(option)}
            style={{
              minHeight: minTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: space[3],
              borderRadius: radius.input,
              borderWidth: 1,
              borderColor: selected ? colors.primaryStrong : colors.border,
              backgroundColor: selected ? colors.primarySoft : 'transparent',
            }}
          >
            <Text color={selected ? colors.primaryText : colors.text}>{label}</Text>
          </Pressable>
        );
      })}
      <Text variant="caption" muted>
        {t('settings.appearance.hint')}
      </Text>
    </View>
  );
}
