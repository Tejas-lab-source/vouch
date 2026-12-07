// @ts-check
import { DISCOVERABILITY_OPTIONS, useUpdateSearchSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * Who can find me in Search (Phase 21, ADR 0088). Nothing is preselected: `value` is null until
 * the person chooses, and each choice is saved at once.
 * @param {{ value: 'nobody' | 'my_college' | 'all_colleges' | null, onSaved?: () => void }} props
 */
export function DiscoverabilityChoice({ value, onSaved }) {
  const { space } = useTheme();
  const save = useUpdateSearchSettings();
  return (
    <View style={{ gap: space[2] }} accessibilityRole="radiogroup">
      <Text variant="label">{t('search.discover.title')}</Text>
      <Text muted>{t('search.discover.intro')}</Text>
      {DISCOVERABILITY_OPTIONS.map((option) => (
        <View key={option.value}>
          <Choice
            wide
            label={t(option.labelKey)}
            selected={value === option.value}
            onPress={() =>
              save.mutate({ discoverability: option.value }, { onSuccess: () => onSaved?.() })
            }
          />
          <Text muted>{t(option.bodyKey)}</Text>
        </View>
      ))}
      <Text muted>{t('search.discover.note')}</Text>
      {value === null ? <Text accessibilityRole="alert">{t('search.discover.choose')}</Text> : null}
      {save.isError ? <Text accessibilityRole="alert">{t('search.discover.error')}</Text> : null}
    </View>
  );
}
