// @ts-check
import { useNoticeConsent } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Sheet, Text, Toast } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { PrivacyNoticeText } from '../../entities/privacy-notice/PrivacyNoticeText.jsx';

/**
 * Phase 15B (owner decision D10): when the privacy notice changed since I agreed, show the new
 * one once and record my agreement.
 */
export function NoticeConsentGate() {
  const { state, accept } = useNoticeConsent();
  const [later, setLater] = useState(false);
  const data = state.data;
  if (!data?.needed || later) return null;
  return (
    <Sheet open onClose={() => setLater(true)} title={t('notice.updated.title')}>
      <Text>{t('notice.updated.body')}</Text>
      <ScrollView style={{ maxHeight: 360 }}>
        <PrivacyNoticeText version={data.current} />
      </ScrollView>
      {accept.isError ? <Toast message={t('common.error')} tone="error" /> : null}
      <Button
        title={t('notice.updated.accept')}
        loading={accept.isPending}
        onPress={() => accept.mutate(data.current)}
      />
    </Sheet>
  );
}
