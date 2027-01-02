// @ts-check
import { isEmail, isOtp } from '@vouch/domain';
import {
  errorKey,
  gradYearChoices,
  graduationNotice,
  useGraduation,
  useMyProfile,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Input, OtpInput, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { YearPicker } from '../../shared/ui/YearPicker.jsx';

const defaultYear = () => gradYearChoices().at(1) ?? new Date().getFullYear();

/**
 * Graduation (Phase 15A, ADR 0038), above matches and chats: asks older accounts for their
 * graduation year, and lets a student whose year is ending (or ended) confirm with a
 * college-email code.
 */
export function GraduationBanner() {
  const { space } = useTheme();
  const profile = useMyProfile();
  const notice = graduationNotice(profile.data);
  if (!notice) return null;
  return (
    <View style={{ paddingHorizontal: space[4], marginBottom: space[3] }}>
      <Card>
        <Text accessibilityLiveRegion="polite" style={{ marginBottom: space[3] }}>
          {t(notice)}
        </Text>
        {notice === 'graduation.needsYear' ? <YearForm /> : <ReverifyForm />}
      </Card>
    </View>
  );
}

function YearForm() {
  const { setYear } = useGraduation();
  const [year, setYearValue] = useState(defaultYear);
  return (
    <View>
      <YearPicker label={t('graduation.year')} value={year} onChange={setYearValue} />
      {setYear.isError ? <Text accessibilityRole="alert">{t(errorKey(setYear.error))}</Text> : null}
      <Button
        title={t('graduation.saveYear')}
        loading={setYear.isPending}
        onPress={() => setYear.mutate(year)}
      />
    </View>
  );
}

function ReverifyForm() {
  const { sendCode, confirm } = useGraduation();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [year, setYear] = useState(defaultYear);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (confirm.isSuccess) return <Text accessibilityRole="alert">{t('graduation.done')}</Text>;
  if (!sendCode.isSuccess) {
    return (
      <View>
        <Input
          label={t('graduation.email')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          value={email}
          onChangeText={setEmail}
          error={error}
        />
        <Button
          title={t('graduation.sendCode')}
          loading={sendCode.isPending}
          onPress={() => {
            if (!isEmail(email)) return setError(t('auth.email.invalid'));
            setError(null);
            sendCode.mutate(email.trim(), {
              onError: (err) => setError(t(errorKey(err, 'email'))),
            });
          }}
        />
      </View>
    );
  }
  return (
    <View>
      <OtpInput label={t('graduation.code')} value={code} onChange={setCode} error={error} />
      <YearPicker label={t('graduation.newYear')} value={year} onChange={setYear} />
      <Button
        title={t('graduation.confirm')}
        loading={confirm.isPending}
        onPress={() => {
          if (!isOtp(code)) return setError(t('auth.code.invalid'));
          setError(null);
          confirm.mutate(
            { email: email.trim(), code, gradYear: year },
            { onError: (err) => setError(t(errorKey(err))) },
          );
        }}
      />
    </View>
  );
}
