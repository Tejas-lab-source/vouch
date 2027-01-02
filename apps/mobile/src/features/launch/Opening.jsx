// @ts-check
import { useOpening } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Phase 33, Stage 6: the college is not open yet. A countdown to the opening date (set by an
 * admin), and a way to finish the profile meanwhile. Discover opens by itself at zero.
 */
export function OpeningCountdown() {
  const { opensAt, left } = useOpening();
  const router = useRouter();
  const { space, colors, font } = useTheme();
  if (!opensAt) return null;
  const parts = /** @type {const} */ ([
    [left.days, 'simple.opening.days'],
    [left.hours, 'simple.opening.hours'],
    [left.minutes, 'simple.opening.minutes'],
    [left.seconds, 'simple.opening.seconds'],
  ]);
  return (
    <View style={{ padding: space[5], gap: space[3], alignItems: 'center' }}>
      <Text variant="h2" style={{ textAlign: 'center' }}>
        {t('simple.opening.title')}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: space[2],
          maxWidth: '100%',
        }}
        accessible
        accessibilityLabel={opensAt.toLocaleString()}
      >
        {parts.map(([value, key]) => (
          <View
            key={key}
            style={{
              minWidth: 56,
              flexShrink: 1,
              padding: space[2],
              alignItems: 'center',
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 12,
              backgroundColor: colors.surface,
            }}
          >
            <Text style={{ ...font('h1'), color: colors.primary }}>
              {String(value).padStart(2, '0')}
            </Text>
            <Text variant="caption" muted>
              {t(key)}
            </Text>
          </View>
        ))}
      </View>
      <Text muted style={{ textAlign: 'center' }}>
        {t('simple.opening.body')}
      </Text>
      <Button
        variant="secondary"
        title={t('simple.opening.finish')}
        onPress={() => router.push('/profile')}
      />
    </View>
  );
}
