// @ts-check
import {
  usePersonalisation,
  useResetRecommendations,
  useUpdatePersonalisation,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { SWITCH_WEB } from '../../shared/ui/switch-colors.js';
import { Switch, View } from 'react-native';

/**
 * "Personalise my deck" and "Reset my recommendations" (Phase 17, ADR 0060). The switch saves as
 * soon as it changes; the reset asks once, because it cannot be undone.
 */
export function PersonalisationSettings() {
  const { colors, minTouchTarget } = useTheme();
  const settings = usePersonalisation();
  const save = useUpdatePersonalisation();
  const reset = useResetRecommendations();
  const [pending, setPending] = useState(/** @type {boolean | null} */ (null));
  const [asking, setAsking] = useState(false);
  if (!settings.data) return <Skeleton height={44} />;
  const value = pending ?? settings.data.personalise;
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: minTouchTarget,
        }}
      >
        <Text style={{ flex: 1 }}>{t('settings.personalise')}</Text>
        <Switch
          accessibilityLabel={t('settings.personalise')}
          accessibilityHint={t('settings.personalise.hint')}
          value={value}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={colors.onPrimary}
          {...SWITCH_WEB(colors)}
          onValueChange={(v) => {
            setPending(v);
            save.mutate({ personalise: v }, { onSettled: () => setPending(null) });
          }}
        />
      </View>
      <Text variant="caption" muted>
        {t('settings.personalise.hint')}
      </Text>
      {asking ? (
        <View accessibilityLabel={t('settings.personalise.reset')}>
          <Button
            variant="secondary"
            title={t('settings.personalise.resetConfirm')}
            loading={reset.isPending}
            onPress={() => reset.mutate(undefined, { onSettled: () => setAsking(false) })}
          />
          <Button
            variant="secondary"
            title={t('settings.personalise.resetCancel')}
            onPress={() => setAsking(false)}
          />
        </View>
      ) : (
        <Button
          variant="secondary"
          title={t('settings.personalise.reset')}
          onPress={() => setAsking(true)}
        />
      )}
      <Text variant="caption" muted>
        {t('settings.personalise.resetHint')}
      </Text>
      {reset.isSuccess ? (
        <Text accessibilityRole="alert">{t('settings.personalise.resetDone')}</Text>
      ) : null}
      {save.isError || reset.isError ? <Text>{t('common.error')}</Text> : null}
    </View>
  );
}
