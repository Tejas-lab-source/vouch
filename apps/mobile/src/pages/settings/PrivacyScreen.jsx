// @ts-check
import { useConfig, useSession, useWithdrawBiometric } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { PrivacyNoticeText } from '../../entities/privacy-notice/PrivacyNoticeText.jsx';
import { GRIEVANCE_EMAIL, WEB_URL } from '../../shared/config/index.js';

/**
 * The privacy notice in full (the version the server names), the grievance contact and form,
 * and (Phase 15A) withdrawing the live face check consent, with a warning first.
 */
export function PrivacyScreen() {
  const { colors, space } = useTheme();
  const config = useConfig();
  const withdraw = useWithdrawBiometric();
  const { signOut } = useSession();
  const [warning, setWarning] = useState(false);
  const body = { marginBottom: space[3] };
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4] }}
    >
      <Text style={body}>{t('privacy.summary')}</Text>
      <PrivacyNoticeText version={config.data?.privacyNoticeVersion} />
      <Text variant="h2" style={{ ...body, fontSize: 18 }}>
        {t('privacy.grievance.title')}
      </Text>
      <Text style={body}>{t('privacy.grievance.body', { email: GRIEVANCE_EMAIL })}</Text>
      <Button
        variant="secondary"
        title={t('grievance.title')}
        onPress={() => void Linking.openURL(new URL('/grievance', WEB_URL).toString())}
      />
      <Text variant="h2" style={{ ...body, fontSize: 18, marginTop: space[4] }}>
        {t('settings.biometric.title')}
      </Text>
      <Text style={body}>{t('settings.biometric.body')}</Text>
      {withdraw.isSuccess ? <Text style={body}>{t('settings.biometric.done')}</Text> : null}
      <Button
        variant="secondary"
        title={t('settings.biometric.withdraw')}
        onPress={() => setWarning(true)}
      />
      <Sheet
        open={warning}
        onClose={() => setWarning(false)}
        title={t('settings.biometric.withdraw')}
      >
        <Text style={body}>{t('settings.biometric.warning')}</Text>
        {withdraw.isError ? <Text color={colors.dangerText}>{t('common.error')}</Text> : null}
        <Button
          variant="danger"
          title={t('settings.biometric.confirm')}
          loading={withdraw.isPending}
          onPress={() =>
            withdraw.mutate(undefined, {
              onSuccess: (result) => {
                setWarning(false);
                if (result.reverify) void signOut();
              },
            })
          }
        />
      </Sheet>
    </ScrollView>
  );
}
