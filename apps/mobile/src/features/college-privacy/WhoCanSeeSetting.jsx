// @ts-check
import { useDiscoverySettings, useSetDiscoverySettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton, Text, useTheme } from '@vouch/ui-native';
import { Pressable, View } from 'react-native';

/**
 * Phase 24 (ADR 0115, D5, D14): "Who can see my profile". "Only my college" also locks the
 * Discover filter and keeps me on my campus; the server applies both.
 */
export function WhoCanSeeSetting() {
  const settings = useDiscoverySettings();
  const save = useSetDiscoverySettings();
  const { colors, space, radius, minTouchTarget } = useTheme();
  if (!settings.data) return <Skeleton height={88} />;
  const value = save.isPending
    ? (save.variables?.collegeVisibility ?? settings.data.collegeVisibility)
    : settings.data.collegeVisibility;
  return (
    <View style={{ gap: space[2] }} accessibilityRole="radiogroup">
      <Text variant="label">{t('settings.privacy.whoCanSee')}</Text>
      {
        /** @type {const} */ (['all_colleges', 'my_college']).map((option) => {
          const selected = value === option;
          const label = t(
            option === 'my_college'
              ? 'settings.privacy.whoCanSee.mine'
              : 'settings.privacy.whoCanSee.all',
          );
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected, disabled: save.isPending }}
              disabled={save.isPending}
              onPress={() => !selected && save.mutate({ collegeVisibility: option })}
              style={{
                minHeight: minTouchTarget,
                justifyContent: 'center',
                paddingHorizontal: space[3],
                borderRadius: radius.input,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
              }}
            >
              <Text>{label}</Text>
            </Pressable>
          );
        })
      }
      <Text variant="caption" muted>
        {t('settings.privacy.whoCanSee.hint')}
      </Text>
      {save.isError ? (
        <Text accessibilityRole="alert" color={colors.dangerText}>
          {t('common.error')}
        </Text>
      ) : null}
    </View>
  );
}
