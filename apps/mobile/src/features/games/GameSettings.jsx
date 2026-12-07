// @ts-check
/* eslint-disable security/detect-object-injection -- the field is one of two fixed names */
import { useGameSettings, useGamesEnabled, useUpdateGameSettings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Card, Text, useTheme } from '@vouch/ui-native';
import { Switch, View } from 'react-native';

/** Settings: "Flirty games" (off by default; both must turn it on) and "Game suggestions". */
export function GameSettings() {
  const { colors, space } = useTheme();
  const enabled = useGamesEnabled();
  const settings = useGameSettings();
  const update = useUpdateGameSettings();
  if (!enabled || !settings.data) return null;
  const data = settings.data;
  /** @param {'flirty' | 'nudges'} field @param {string} label @param {string} hint */
  const row = (field, label, hint) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
      <View style={{ flex: 1 }}>
        <Text variant="label">{label}</Text>
        <Text color={colors.textMuted}>{hint}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        value={data[field]}
        disabled={update.isPending}
        onValueChange={(value) => update.mutate({ ...data, [field]: value })}
      />
    </View>
  );
  return (
    <Card>
      <Text variant="h2" accessibilityRole="header">
        {t('games.settings.title')}
      </Text>
      {row('flirty', t('games.settings.flirty'), t('games.settings.flirtyHint'))}
      {row('nudges', t('games.settings.nudges'), t('games.settings.nudgesHint'))}
    </Card>
  );
}
