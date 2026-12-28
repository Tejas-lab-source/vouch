// @ts-check
import {
  useDiscoverySettings,
  useSetDiscoverySettings,
  useStudentStatus,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Text, useTheme } from '@vouch/ui-native';
import { Switch, View } from 'react-native';
import { SWITCH_WEB } from '../../shared/ui/switch-colors.js';

/**
 * Phase 30 (ADR 0139, decision 1, A4): "Only show verified students". Off by default, and it
 * works both ways (the server applies it to Discover in both directions). Offered to verified
 * students only.
 */
export function VerifiedOnlySetting() {
  const settings = useDiscoverySettings();
  const student = useStudentStatus();
  const save = useSetDiscoverySettings();
  const { colors, space } = useTheme();
  if (!settings.data || student.data?.studentVerified !== true) return null;
  if (settings.data.verifiedStudentsOnly === undefined) return null;
  const value = save.isPending
    ? (save.variables?.verifiedStudentsOnly ?? settings.data.verifiedStudentsOnly)
    : settings.data.verifiedStudentsOnly;
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        <Text style={{ flex: 1 }}>{t('student.verifiedOnly.label')}</Text>
        <Switch
          value={value}
          disabled={save.isPending}
          onValueChange={(next) => save.mutate({ verifiedStudentsOnly: next })}
          trackColor={{ true: colors.primary, false: colors.border }}
          thumbColor={colors.onPrimary}
          {...SWITCH_WEB(colors)}
          accessibilityLabel={t('student.verifiedOnly.label')}
          accessibilityHint={t('student.verifiedOnly.hint')}
        />
      </View>
      <Text variant="caption" muted>
        {t('student.verifiedOnly.hint')}
      </Text>
      {save.isError ? <Text accessibilityRole="alert">{t('common.error')}</Text> : null}
    </View>
  );
}

/**
 * Phase 30 (A4): the one-time notice about face-verified members, with the switch, shown
 * before a student sees any face-verified account (the server keeps them out until it is seen).
 */
export function FaceAccountsNotice() {
  const settings = useDiscoverySettings();
  const save = useSetDiscoverySettings();
  const { space } = useTheme();
  if (!settings.data?.faceNoticeDue) return null;
  /** @param {boolean} only */
  const choose = (only) => save.mutate({ verifiedStudentsOnly: only, faceNoticeSeen: true });
  return (
    <Card>
      <View style={{ gap: space[3] }}>
        <Text variant="h2" accessibilityRole="header">
          {t('student.notice.title')}
        </Text>
        <Text>{t('student.notice.body')}</Text>
        <Button
          title={t('student.notice.everyone')}
          loading={save.isPending}
          onPress={() => choose(false)}
        />
        <Button
          variant="ghost"
          title={t('student.notice.only')}
          disabled={save.isPending}
          onPress={() => choose(true)}
        />
        {save.isError ? <Text accessibilityRole="alert">{t('common.error')}</Text> : null}
      </View>
    </Card>
  );
}
