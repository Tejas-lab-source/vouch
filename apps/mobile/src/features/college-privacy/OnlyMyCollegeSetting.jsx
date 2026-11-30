// @ts-check
import { useMyProfile, useUpdateProfile } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { SWITCH_WEB } from '../../shared/ui/switch-colors.js';
import { Switch, View } from 'react-native';

/** "Only my college" (Phase 15A, ADR 0029): off by default, both ways. Saved on change. */
export function OnlyMyCollegeSetting() {
  const { colors, minTouchTarget } = useTheme();
  const profile = useMyProfile();
  const save = useUpdateProfile();
  // The new value shows at once (and reverts if saving fails).
  const [pending, setPending] = useState(/** @type {boolean | null} */ (null));
  if (!profile.data) return <Skeleton height={44} />;
  const value = pending ?? profile.data.onlyMyCollege ?? false;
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
        <Text style={{ flex: 1 }}>{t('settings.onlyMyCollege')}</Text>
        <Switch
          accessibilityLabel={t('settings.onlyMyCollege')}
          accessibilityHint={t('settings.onlyMyCollege.hint')}
          value={value}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={colors.onPrimary}
          {...SWITCH_WEB(colors)}
          onValueChange={(v) => {
            setPending(v);
            save.mutate({ onlyMyCollege: v }, { onSettled: () => setPending(null) });
          }}
        />
      </View>
      <Text variant="caption" muted>
        {t('settings.onlyMyCollege.hint')}
      </Text>
    </View>
  );
}
