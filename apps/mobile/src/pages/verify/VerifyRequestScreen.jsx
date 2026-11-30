// @ts-check
import { useConfig, useVerificationRequest } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { FaceCheck } from '../../features/face-check/FaceCheck.jsx';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * A moderator asked for a short live face check (Phase 15A, ADR 0035): the biometric consent
 * first (recorded separately), then the check. It is never matched against the profile photos:
 * a Path 2 account is matched against its reference photo; otherwise a moderator decides by eye.
 */
export function VerifyRequestScreen() {
  const { colors, space } = useTheme();
  const v = useVerificationRequest();
  const config = useConfig();
  const [agreed, setAgreed] = useState(false);
  const [consented, setConsented] = useState(false);
  const body = { marginBottom: space[3] };
  const request = v.request.data?.request;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4] }}
    >
      <Text variant="h2" accessibilityRole="header" style={body}>
        {t('verifyRequest.title')}
      </Text>
      {request?.status === 'passed' ? (
        <Text accessibilityLiveRegion="polite">{t('verifyRequest.passed')}</Text>
      ) : null}
      {request?.status === 'in_review' || request?.status === 'failed' ? (
        <Text accessibilityLiveRegion="polite">
          {t(request.status === 'in_review' ? 'verifyRequest.inReview' : 'verifyRequest.failed')}
        </Text>
      ) : null}
      {v.open ? (
        <>
          <Text style={body}>
            {t('verifyRequest.body', { date: new Date(v.open.dueAt).toLocaleDateString() })}
          </Text>
          {consented ? (
            <FaceCheck
              start={() => v.startFace.mutateAsync()}
              finish={(input) => v.finishFace.mutateAsync(input)}
              webLink={() => v.webLink.mutateAsync()}
            />
          ) : (
            <>
              <Choice
                wide
                kind="checkbox"
                label={t('verifyRequest.consent')}
                selected={agreed}
                onPress={() => setAgreed(!agreed)}
              />
              {v.consent.isError ? (
                <Text color={colors.dangerText}>{t('common.error')}</Text>
              ) : null}
              <Button
                title={t('verifyRequest.start')}
                disabled={!agreed || !config.data}
                loading={v.consent.isPending}
                onPress={() =>
                  v.consent.mutate(config.data?.privacyNoticeVersion ?? '', {
                    onSuccess: () => setConsented(true),
                  })
                }
              />
            </>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}
