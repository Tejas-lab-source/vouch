// @ts-check
import { useVerificationRequest, useWarnings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Phase 15A (ADR 0035): a moderator's warning (until acknowledged) and an open request for a
 * live face check.
 */
export function SafetyNotices() {
  const { colors, space, radius } = useTheme();
  const router = useRouter();
  const { pending, acknowledge } = useWarnings();
  const { open } = useVerificationRequest();
  const warning = pending.at(0);
  if (!warning && !open) return null;
  const box = {
    gap: space[2],
    margin: space[3],
    padding: space[3],
    borderRadius: radius.card,
    backgroundColor: colors.warningSoft,
  };
  return (
    <>
      {open ? (
        <View style={box} accessibilityRole="alert">
          <Text color={colors.warningText}>{t('verifyRequest.banner')}</Text>
          <Button title={t('verifyRequest.start')} onPress={() => router.push('/verify-request')} />
        </View>
      ) : null}
      {warning ? (
        <View style={box} accessibilityRole="alert">
          <Text variant="label" color={colors.warningText}>
            {t('warning.title')}
          </Text>
          <Text color={colors.warningText}>{warning.reason}</Text>
          <Button
            variant="secondary"
            title={t('warning.ack')}
            loading={acknowledge.isPending}
            onPress={() => acknowledge.mutate(warning.warningId)}
          />
        </View>
      ) : null}
    </>
  );
}
