// @ts-check
import { isAdult, isEmail, isIsoDate, isOtp } from '@vouch/domain';
import {
  appealTokenOf,
  endedNoticeKey,
  errorKey,
  gradYearChoices,
  Slot,
  useConfig,
  useFlags,
  useServices,
  useSignupDraft,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { privacyNotice } from '@vouch/i18n/privacy-notice';
import {
  Button,
  Icon,
  Input,
  Lock,
  Mail,
  OtpInput,
  Sheet,
  ShieldCheck,
  Text,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { setAppealToken } from '../../shared/lib/appeal-token.js';
import { SWITCH_WEB } from '../../shared/ui/switch-colors.js';
import { ScrollView, Switch, View } from 'react-native';
import { PrivacyNoticeText } from '../../entities/privacy-notice/PrivacyNoticeText.jsx';
import { BirthDatePicker } from '../../shared/ui/BirthDatePicker.jsx';
import { YearPicker } from '../../shared/ui/YearPicker.jsx';
import { CollegePicker } from './CollegePicker.jsx';
import { FaceSignup } from './FaceSignup.jsx';

/** Sign-in on mobile: the same steps and rules as the web (shared flow in features-core). */
export function SignInForm() {
  const { auth, session } = useServices();
  // Why the last session ended (another device signed in), shown above the form (Phase 15A).
  const [endedNotice] = useState(() => endedNoticeKey(session));
  const config = useConfig();
  const { colors, space } = useTheme();

  const [state, setState] = useState(/** @type {any} */ ({ step: 'signedOut' }));
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [birthDate, setBirthDate] = useState('');
  // Phase 24 (D8): the first name is asked at sign-up, behind onboarding.v2.
  const [firstName, setFirstName] = useState('');
  const askName = /** @type {any} */ (config.data)?.flags?.['onboarding.v2'] === true;
  const [inviteCode, setInviteCode] = useState('');
  // Phase 15A (ADR 0038): college-email accounts give their graduation year at sign-up.
  const [gradYear, setGradYear] = useState(() => gradYearChoices().at(1) ?? 2028);
  // Phase 15A, Path 2: a personal email and a student ID, for students without a college email.
  const [idCard, setIdCard] = useState(false);
  // Offered only while the server allows it (`auth.id_card`: off until SMS and face checks are set up).
  const flags = useFlags();
  const idCardOffered = flags['auth.id_card'] !== false;
  // Phase 30 (A1): the server's one combined availability check; off unless it says true.
  const faceOffered = flags['auth.face_signup.v1'] === true;
  const [faceSignup, setFaceSignup] = useState(false);
  const [collegeId, setCollegeId] = useState('');
  const [biometric, setBiometric] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // Phase 33, Stage 6: the college email was refused; offer the waitlist (launch.waitlist.v1).
  const [domainRefused, setDomainRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const noticeVersion = config.data?.privacyNoticeVersion ?? null;
  // Consent is only asked for a notice this build can show (Phase 14).
  const noticeShown = privacyNotice(noticeVersion) !== null;
  const [readingNotice, setReadingNotice] = useState(false);
  const router = useRouter();
  // Phase 33: what was typed survives closing the app (never the code or the invite).
  const signupDraft = useSignupDraft();
  const [restored, setRestored] = useState(false);
  const [inviteAsked, setInviteAsked] = useState(false);
  useEffect(() => {
    const saved = signupDraft.draft;
    if (!saved || restored) return;
    setRestored(true);
    if (saved.email) setEmail(saved.email);
    if (saved.firstName) setFirstName(saved.firstName);
    if (saved.birthDate) setBirthDate(saved.birthDate);
    if (saved.gradYear) setGradYear(saved.gradYear);
    if (saved.idCard && idCardOffered) setIdCard(true);
    if (saved.step === 'codeSent' && saved.email)
      setState({ step: 'codeSent', email: saved.email });
  }, [signupDraft.draft, restored, idCardOffered]);
  useEffect(() => {
    if (!restored) return;
    signupDraft.save({ email, firstName, birthDate, gradYear, idCard });
  }, [restored, email, firstName, birthDate, gradYear, idCard, signupDraft]);

  /** @param {() => Promise<any>} action */
  const run = async (action) => {
    setBusy(true);
    setError(null);
    setDomainRefused(false);
    try {
      const next = await action();
      if (next) setState(next);
      if (next?.step === 'codeSent') signupDraft.save({ step: 'codeSent' });
      if (next?.step === 'signedIn') signupDraft.clear();
    } catch (e) {
      // Phase 15A (ADR 0035): a banned account may appeal once, with an appeal-only token.
      const token = appealTokenOf(e);
      if (token) {
        setAppealToken(token);
        router.push('/appeal');
        return;
      }
      const code = /** @type {{ code?: string }} */ (e)?.code;
      if (code === 'INVITE_CODE_REQUIRED' || code === 'INVITE_CODE_INVALID') setInviteAsked(true);
      if (code === 'EMAIL_DOMAIN_NOT_ALLOWED') setDomainRefused(true);
      setError(t(errorKey(e, 'email')));
    } finally {
      setBusy(false);
    }
  };

  if (faceSignup) return <FaceSignup onBack={() => setFaceSignup(false)} />;

  if (state.step === 'signedOut') {
    return (
      <View>
        {endedNotice ? (
          <Text accessibilityRole="alert" style={{ textAlign: 'center', marginBottom: space[3] }}>
            {t(endedNotice)}
          </Text>
        ) : null}
        <StepHead
          icon={Mail}
          title={t(idCard ? 'auth.idCard.title' : 'auth.title')}
          {...(idCard ? { body: t('auth.idCard.body') } : {})}
        />
        <Input
          label={t(idCard ? 'auth.idCard.email' : 'auth.email.label')}
          placeholder={t('auth.email.placeholder')}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          value={email}
          onChangeText={setEmail}
          error={error}
        />
        <Button
          title={t('common.continue')}
          loading={busy}
          onPress={() =>
            isEmail(email)
              ? void run(() => auth.requestCode(email.trim(), { idCard }))
              : setError(t('auth.email.invalid'))
          }
        />
        {faceOffered && !idCard ? (
          <Button
            variant="ghost"
            // Phase 31 (ADR 0144): no mention of a phone while the phone step is off.
            title={t(
              config.data?.faceSignup?.phoneRequired === false
                ? 'auth.face.switchNoPhone'
                : 'auth.face.switch',
            )}
            onPress={() => {
              setFaceSignup(true);
              setError(null);
            }}
          />
        ) : null}
        {idCardOffered ? (
          <Button
            variant="ghost"
            title={t(idCard ? 'auth.idCard.back' : 'auth.idCard.switch')}
            onPress={() => {
              setIdCard(!idCard);
              setError(null);
            }}
          />
        ) : null}
        <Text variant="caption" muted style={{ textAlign: 'center', marginTop: space[3] }}>
          {t('auth.welcome.terms')}
        </Text>
        {domainRefused && !idCard ? (
          <Slot
            name="auth.domainNotAllowed"
            render={(item) => <item.component email={email.trim()} />}
          />
        ) : null}
      </View>
    );
  }
  if (state.step === 'codeSent') {
    return (
      <View>
        <StepHead
          icon={ShieldCheck}
          title={t('auth.code.title')}
          body={t('auth.code.sent', { email: state.email })}
        />
        <OtpInput label={t('auth.code.label')} value={code} onChange={setCode} error={error} />
        <Button
          title={t('common.continue')}
          loading={busy}
          onPress={() =>
            isOtp(code)
              ? void run(() => auth.verify({ email: state.email, code, idCard }))
              : setError(t('auth.code.invalid'))
          }
        />
        <Button
          title={t('auth.code.resend')}
          variant="ghost"
          onPress={() => void run(() => auth.requestCode(state.email, { idCard }))}
        />
        <Button
          title={t('auth.code.changeEmail')}
          variant="ghost"
          onPress={() => {
            setCode('');
            setError(null);
            setState({ step: 'signedOut' });
            signupDraft.save({ step: 'signedOut' });
          }}
        />
      </View>
    );
  }
  if (state.step === 'needsDetails') {
    return (
      <View>
        <StepHead icon={Lock} title={t('auth.signup.title')} />
        {/* Phase 24 (D8): the college comes from the verified email, read-only. */}
        {askName && !idCard && state.college ? (
          <Text muted accessibilityRole="text">
            {t('signup.verifiedAs', { college: state.college.shortName ?? state.college.name })}
          </Text>
        ) : null}
        {askName ? (
          <Input
            label={t('signup.firstName.label')}
            hint={t('signup.firstName.hint')}
            autoComplete="given-name"
            maxLength={50}
            value={firstName}
            onChangeText={setFirstName}
          />
        ) : null}
        {/* Phase 33: tap day, month and year instead of typing a date. */}
        <BirthDatePicker
          label={t('auth.signup.birthDate')}
          hint={t('auth.signup.birthDate.hint')}
          value={birthDate}
          onChange={setBirthDate}
          error={error}
        />
        {idCard ? (
          <CollegePicker
            colleges={/** @type {any} */ (config.data)?.colleges ?? []}
            value={collegeId}
            onChange={setCollegeId}
          />
        ) : (
          <YearPicker label={t('auth.signup.gradYear')} value={gradYear} onChange={setGradYear} />
        )}
        {/* Phase 33: only for colleges that need an invite (and when the server asked for one). */}
        {idCard || state.inviteRequired !== false || inviteAsked ? (
          <Input
            label={t('auth.signup.invite')}
            hint={t('auth.signup.invite.hint')}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={24}
            value={inviteCode}
            onChangeText={setInviteCode}
          />
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: 44,
            marginBottom: space[4],
          }}
        >
          <Switch
            value={consent}
            onValueChange={setConsent}
            trackColor={{ true: colors.primary, false: colors.border }}
            thumbColor={colors.onPrimary}
            {...SWITCH_WEB(colors)}
            accessibilityLabel={t('auth.signup.consent', { version: noticeVersion ?? '—' })}
          />
          <Text style={{ marginLeft: space[3], flex: 1 }}>
            {t('auth.signup.consent', { version: noticeVersion ?? '—' })}
          </Text>
        </View>
        {idCard ? (
          // Separate and explicit (DPDP; ADR 0032): never bundled with the notice consent.
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: 44,
              marginBottom: space[4],
            }}
          >
            <Switch
              value={biometric}
              onValueChange={setBiometric}
              trackColor={{ true: colors.primary, false: colors.border }}
              thumbColor={colors.onPrimary}
              {...SWITCH_WEB(colors)}
              accessibilityLabel={t('auth.idCard.biometric')}
            />
            <Text style={{ marginLeft: space[3], flex: 1 }}>{t('auth.idCard.biometric')}</Text>
          </View>
        ) : null}
        <Button
          variant="ghost"
          title={t('auth.signup.readNotice')}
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
        <Button
          title={t('auth.signup.submit')}
          loading={busy}
          onPress={() => {
            if (!isIsoDate(birthDate) || !isAdult(birthDate, new Date()))
              return setError(t('auth.signup.underage'));
            if (!noticeShown || !noticeVersion) return setError(t('privacy.notice.unavailable'));
            if (!consent) return setError(t('auth.signup.consent.required'));
            if (askName && !firstName.trim()) return setError(t('signup.firstName.required'));
            if (idCard && !collegeId) return setError(t('auth.idCard.college.required'));
            if (idCard && !biometric) return setError(t('auth.idCard.biometric.required'));
            void run(() =>
              auth.verify({
                email: state.email,
                code: state.code,
                idCard,
                signup: {
                  birthDate,
                  ...(askName && firstName.trim() ? { firstName: firstName.trim() } : {}),
                  ...(idCard
                    ? { collegeId, biometricConsent: /** @type {const} */ (true) }
                    : { gradYear }),
                  consent: { noticeVersion, purposes: ['matching'] },
                  ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
                },
              }),
            );
          }}
        />
      </View>
    );
  }
  return null;
}

/** The round pink badge and heading above each step. @param {{ icon: any, title: string, body?: string }} props */
function StepHead({ icon, title, body }) {
  const { colors, space } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space[2], marginBottom: space[6] }}>
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: colors.secondary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon icon={icon} size={28} color={colors.primaryText} />
      </View>
      <Text variant="h2" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text muted style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
    </View>
  );
}
