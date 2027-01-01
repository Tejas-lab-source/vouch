// @ts-check
import { useBioNudge } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Phase 33 (Stage 3): a gentle "add a bio" card after the first match. Optional, never blocks,
 * and "Not now" hides it on this device. Shown only with `onboarding.simple.v1`.
 * @param {{ hasMatch: boolean }} props
 */
export function BioNudge({ hasMatch }) {
  const nudge = useBioNudge(hasMatch);
  const router = useRouter();
  const { space } = useTheme();
  if (!nudge.show) return null;
  return (
    <View style={{ paddingHorizontal: space[3], marginBottom: space[3] }}>
      <Card>
        <Text variant="label">{t('simple.bioNudge.title')}</Text>
        <Text style={{ marginVertical: space[2] }}>{t('simple.bioNudge.body')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Button title={t('simple.bioNudge.action')} onPress={() => router.push('/profile')} />
          <Button variant="ghost" title={t('simple.bioNudge.dismiss')} onPress={nudge.dismiss} />
        </View>
      </Card>
    </View>
  );
}
