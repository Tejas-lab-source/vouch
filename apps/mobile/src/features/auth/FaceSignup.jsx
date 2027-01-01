// @ts-check
import {
  isAdult,
  isEmail,
  isIsoDate,
  isOtp,
  maskPhone,
  normaliseIndianMobile,
} from '@vouch/domain';
import {
  errorKey,
  gradYearChoices,
  useConfig,
  useResendCountdown,
  useServices,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { isShippedNotice } from '@vouch/i18n/privacy-notice-versions';
import { Button, Input, OtpInput, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { PrivacyNoticeText } from '../../entities/privacy-notice/PrivacyNoticeText.jsx';
import { SWITCH_WEB } from '../../shared/ui/switch-colors.js';
import { YearPicker } from '../../shared/ui/YearPicker.jsx';
import { BirthDatePicker } from '../../shared/ui/BirthDatePicker.jsx';
import { CollegePicker } from './CollegePicker.jsx';

const STEP_KEYS = /** @type {const} */ ([
  'face.step.phone',
  'face.step.email',
  'face.step.details',
  'face.step.photo',
  'face.step.live',
]);
/** Phase 31 (ADR 0144): without the phone step (`faceSignup.phoneRequired: false`). */
const STEP_KEYS_NO_PHONE = /** @type {const} */ ([
  'face.step.email',
  'face.step.details',
  'face.step.photo',
  'face.step.live',
]);

/**
 * Phase 30 (ADR 0138) on the phone: sign-up with a phone and a face, for students without a
 * college email. The same steps as the web: a short notice, phone → SMS code → any email →
 * email code → details; the photo and live check follow on the verify screen. The signup
 * ticket lives only in this component's state: never stored, never logged.
 * Phase 31 (ADR 0144): with `faceSignup.phoneRequired: false` the phone steps are skipped and no
 * text mentions a phone code; a setting changed mid-sign-up is followed as on the web.
 * @param {{ onBack: () => void }} props
 */
export function FaceSignup({ onBack }) {
  const { auth } = useServices();
  const config = useConfig();
  const { space } = useTheme();
  const [noticeRead, setNoticeRead] = useState(false);
  const [readingNotice, setReadingNotice] = useState(false);
  const [state, setState] = useState(/** @type {any} */ ({ step: 'signedOut' }));
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const countdown = useResendCountdown();
  const noticeVersion = config.data?.privacyNoticeVersion ?? null;
  const phoneRequired = config.data?.faceSignup?.phoneRequired !== false;
  const stepKeys = phoneRequired ? STEP_KEYS : STEP_KEYS_NO_PHONE;

  /** @param {() => Promise<any>} action */
  const run = async (action) => {
    setBusy(true);
    setError(null);
    try {
      const next = await action();
      if (next) {
        setState(next);
        setCode('');
      }
      return true;
    } catch (e) {
      const code = /** @type {any} */ (e)?.code;
      // Phase 31: the phone step was turned off mid-sign-up; carry on from the email.
      if (code === 'FEATURE_DISABLED' && state.step === 'phoneCodeSent') {
        const fresh = await config.refetch();
        if (fresh.data?.faceSignup?.phoneRequired === false) {
          setState(await auth.startFaceWithoutPhone());
          return false;
        }
      }
      // An expired ticket starts again from the phone; so does a sign-up that now needs one.
      if (code === 'SIGNUP_TICKET_INVALID') {
        const hadPhone = Boolean(state.face?.ticket);
        setError(t(hadPhone ? errorKey(e, 'face') : 'auth.face.phoneNowRequired'));
        if (!hadPhone) await config.refetch();
        setState({ step: 'signedOut' });
        return false;
      }
      setError(t(errorKey(e, 'face')));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const e164 = normaliseIndianMobile(phone);
  const current =
    state.step === 'signedOut' || state.step === 'phoneCodeSent'
      ? 'face.step.phone'
      : state.step === 'needsDetails'
        ? 'face.step.details'
        : 'face.step.email';
  const index = Math.max(0, /** @type {readonly string[]} */ (stepKeys).indexOf(current));
  const progress = (
    <Text muted accessibilityLiveRegion="polite">
      {`${t('face.progress', { n: index + 1, total: stepKeys.length })} · ${t(stepKeys.at(index) ?? 'face.step.email')}`}
    </Text>
  );
  const notice = (
    <>
      <Button
        variant="ghost"
        title={t('face.notice.read')}
        onPress={() => setReadingNotice(true)}
      />
      <Sheet
        open={readingNotice}
        onClose={() => setReadingNotice(false)}
        title={t('settings.privacy.title')}
      >
        <ScrollView style={{ maxHeight: 480 }}>
          <PrivacyNoticeText version={noticeVersion} />
        </ScrollView>
      </Sheet>
    </>
  );
  /** @param {() => void} resend */
  const resendButton = (resend) => (
    <Button
      variant="ghost"
      disabled={countdown.left > 0}
      title={
        countdown.left > 0 ? t('face.resendIn', { seconds: countdown.left }) : t('face.resend')
      }
      onPress={resend}
    />
  );

  // Without the phone step, the notice leads straight to the email.
  if (!noticeRead || (!phoneRequired && state.step === 'signedOut')) {
    return (
      <View style={{ gap: space[3] }}>
        <Text variant="h2" accessibilityRole="header">
          {t('face.notice.title')}
        </Text>
        <Text muted>{t(phoneRequired ? 'face.intro' : 'face.intro.noPhone')}</Text>
        <Text>{t(phoneRequired ? 'face.notice.body' : 'face.notice.body.noPhone')}</Text>
        {notice}
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        <Button
          title={t('face.notice.continue')}
          // Wait for the config: it decides whether the phone step comes first.
          loading={busy || config.isPending}
          onPress={() => {
            setNoticeRead(true);
            if (!phoneRequired) void run(() => auth.startFaceWithoutPhone());
          }}
        />
        <Button variant="ghost" title={t('common.back')} onPress={onBack} />
      </View>
    );
  }

  if (state.step === 'signedOut' || state.step === 'phoneCodeSent') {
    const sent = state.step === 'phoneCodeSent';
    return (
      <View style={{ gap: space[2] }}>
        <Text variant="h2" accessibilityRole="header">
          {t('face.title')}
        </Text>
        {progress}
        <Input
          label={t('face.phone.label')}
          hint={t('face.phone.hint')}
          keyboardType="phone-pad"
          autoComplete="tel"
          value={phone}
          onChangeText={setPhone}
          editable={!sent}
          error={sent ? null : error}
        />
        {sent ? (
          <>
            <Text muted accessibilityLiveRegion="polite">
              {t('face.phone.sent', { phone: maskPhone(e164 ?? '') })}
            </Text>
            <OtpInput label={t('face.phone.code')} value={code} onChange={setCode} error={error} />
          </>
        ) : null}
        <Button
          title={sent ? t('common.continue') : t('face.phone.send')}
          loading={busy}
          onPress={() => {
            if (!e164) return setError(t('face.phone.invalid'));
            if (!sent) {
              void run(() => auth.requestPhoneCode(e164)).then((ok) => ok && countdown.restart());
              return undefined;
            }
            if (!isOtp(code)) return setError(t('auth.code.invalid'));
            void run(() => auth.verifyPhoneCode(e164, code));
            return undefined;
          }}
        />
        {sent ? (
          <>
            {resendButton(
              () =>
                void run(() => auth.requestPhoneCode(e164 ?? phone)).then(
                  (ok) => ok && countdown.restart(),
                ),
            )}
            <Button
              variant="ghost"
              title={t('face.phone.edit')}
              onPress={() => {
                setState({ step: 'signedOut' });
                setCode('');
                setError(null);
              }}
            />
          </>
        ) : (
          <Button variant="ghost" title={t('common.back')} onPress={onBack} />
        )}
      </View>
    );
  }

  if (state.step === 'faceEmail' || state.step === 'codeSent') {
    const sent = state.step === 'codeSent';
    return (
      <View style={{ gap: space[2] }}>
        <Text variant="h2" accessibilityRole="header">
          {t('face.email.title')}
        </Text>
        {progress}
        {state.face.phone ? (
          <Text muted>{t('face.email.phoneVerified', { phone: state.face.phone })}</Text>
        ) : null}
        {sent ? (
          <>
            <Text muted>{t('auth.code.sent', { email: state.email })}</Text>
            <OtpInput label={t('auth.code.label')} value={code} onChange={setCode} error={error} />
          </>
        ) : (
          <>
            <Text muted>{t('face.email.body')}</Text>
            <Input
              label={t('auth.idCard.email')}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              error={error}
            />
          </>
        )}
        <Button
          title={t('common.continue')}
          loading={busy}
          onPress={() => {
            if (!sent) {
              if (!isEmail(email)) return setError(t('auth.email.invalid'));
              void run(() => auth.requestCode(email.trim(), { face: state.face })).then(
                (ok) => ok && countdown.restart(),
              );
              return undefined;
            }
            if (!isOtp(code)) return setError(t('auth.code.invalid'));
            void run(() => auth.verify({ email: state.email, code, face: state.face }));
            return undefined;
          }}
        />
        {sent
          ? resendButton(
              () =>
                void run(() => auth.requestCode(state.email, { face: state.face })).then(
                  (ok) => ok && countdown.restart(),
                ),
            )
          : null}
      </View>
    );
  }

  if (state.step === 'needsDetails') {
    return (
      <Details
        busy={busy}
        error={error}
        setError={setError}
        progress={progress}
        notice={notice}
        noticeVersion={noticeVersion}
        onSubmit={(signup) =>
          void run(() =>
            auth.verify({ email: state.email, code: state.code, face: state.face, signup }),
          )
        }
      />
    );
  }
  return null;
}

/**
 * @param {{
 *   busy: boolean, error: string | null, setError: (e: string | null) => void,
 *   progress: import('react').ReactNode, notice: import('react').ReactNode,
 *   noticeVersion: string | null,
 *   onSubmit: (signup: { birthDate: string, firstName: string, gradYear: number, inviteCode?: string, collegeId: string, biometricConsent: true, consent: { noticeVersion: string, purposes: string[] } }) => void,
 * }} props
 */
function Details({ busy, error, setError, progress, notice, noticeVersion, onSubmit }) {
  const config = useConfig();
  const { colors, space } = useTheme();
  const [firstName, setFirstName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [gradYear, setGradYear] = useState(() => gradYearChoices().at(1) ?? 2028);
  const [inviteCode, setInviteCode] = useState('');
  const [consent, setConsent] = useState(false);
  const [biometric, setBiometric] = useState(false);
  /** @param {{ value: boolean, onChange: (v: boolean) => void, label: string }} props */
  const ConsentRow = ({ value, onChange, label }) => (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, marginBottom: space[4] }}
    >
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.border }}
        thumbColor={colors.onPrimary}
        {...SWITCH_WEB(colors)}
        accessibilityLabel={label}
      />
      <Text style={{ marginLeft: space[3], flex: 1 }}>{label}</Text>
    </View>
  );
  return (
    <View>
      <Text variant="h2" accessibilityRole="header">
        {t('auth.signup.title')}
      </Text>
      {progress}
      <Input
        label={t('signup.firstName.label')}
        hint={t('signup.firstName.hint')}
        autoComplete="given-name"
        maxLength={50}
        value={firstName}
        onChangeText={setFirstName}
      />
      <BirthDatePicker
        label={t('auth.signup.birthDate')}
        hint={t('auth.signup.birthDate.hint')}
        value={birthDate}
        onChange={setBirthDate}
      />
      <CollegePicker
        colleges={/** @type {any} */ (config.data)?.colleges ?? []}
        value={collegeId}
        onChange={setCollegeId}
      />
      <Text variant="caption" muted style={{ marginBottom: space[3] }}>
        {t('face.details.collegeHint')}
      </Text>
      <YearPicker label={t('face.details.gradYear')} value={gradYear} onChange={setGradYear} />
      <Input
        label={t('auth.signup.invite')}
        hint={t('auth.signup.invite.hint')}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={24}
        value={inviteCode}
        onChangeText={setInviteCode}
      />
      <ConsentRow
        value={consent}
        onChange={setConsent}
        label={t('auth.signup.consent', { version: noticeVersion ?? '—' })}
      />
      {/* Separate and explicit (DPDP; ADR 0032): never bundled with the notice consent. */}
      <ConsentRow value={biometric} onChange={setBiometric} label={t('face.details.biometric')} />
      {notice}
      <Text muted style={{ marginBottom: space[2] }}>
        {t('face.details.next')}
      </Text>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Button
        title={t('auth.signup.submit')}
        loading={busy}
        onPress={() => {
          if (!firstName.trim()) return setError(t('signup.firstName.required'));
          if (!isIsoDate(birthDate) || !isAdult(birthDate, new Date())) {
            return setError(t('auth.signup.underage'));
          }
          if (!collegeId) return setError(t('face.details.collegeRequired'));
          if (!isShippedNotice(noticeVersion) || !noticeVersion) {
            return setError(t('privacy.notice.unavailable'));
          }
          if (!consent) return setError(t('auth.signup.consent.required'));
          if (!biometric) return setError(t('face.details.biometricRequired'));
          onSubmit({
            firstName: firstName.trim(),
            birthDate,
            collegeId,
            gradYear,
            biometricConsent: true,
            consent: { noticeVersion, purposes: ['matching'] },
            ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
          });
          return undefined;
        }}
      />
    </View>
  );
}
