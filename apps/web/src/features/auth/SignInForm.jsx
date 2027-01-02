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
import { isShippedNotice } from '@vouch/i18n/privacy-notice-versions';
import {
  Button,
  Icon,
  Input,
  Lock,
  Mail,
  Modal,
  OtpInput,
  ShieldCheck,
  Skeleton,
} from '@vouch/ui-web';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

/** The notice text loads only when the student opens it (Phase 15B, ADR 0047). */
const PrivacyNoticeText = lazy(async () => ({
  default: (await import('../../entities/privacy-notice/PrivacyNoticeText.jsx')).PrivacyNoticeText,
}));

/**
 * Phase 30 (ADR 0138): the phone + face sign-up and its strings, as their own chunk, loaded only
 * when someone picks it (the first download stays under its budget).
 */
const FaceSignup = lazy(async () => {
  const [module] = await Promise.all([import('./FaceSignup.jsx'), import('@vouch/i18n/face')]);
  return { default: module.FaceSignup };
});

/**
 * Sign-in: college email → six-digit code → (first time) birth date and consent → signed in.
 * Validation runs on the client first (the same rules as the server), and server errors are
 * shown through i18n keys.
 */
export function SignInForm() {
  const { auth, session } = useServices();
  // Why the last session ended (another device signed in), shown once above the form.
  const [endedNotice] = useState(() => endedNoticeKey(session));
  const config = useConfig();
  // Phase 24 (D8): the new sign-up (first name, verified college) behind onboarding.v2.
  const askName = /** @type {any} */ (config.data)?.flags?.['onboarding.v2'] === true;
  const [state, setState] = useState(/** @type {any} */ ({ step: 'signedOut' }));
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [birthDate, setBirthDate] = useState('');
  // Phase 24 (D8): the first name is asked at sign-up.
  const [firstName, setFirstName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteAsked, setInviteAsked] = useState(false);
  // Phase 15A (ADR 0038): college-email accounts give their graduation year at sign-up.
  const [gradYear, setGradYear] = useState(() => gradYearChoices().at(1) ?? 2028);
  const [consent, setConsent] = useState(false);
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
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // Phase 33, Stage 6: the college email was refused; offer the waitlist (launch.waitlist.v1).
  const [domainRefused, setDomainRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const noticeVersion = config.data?.privacyNoticeVersion ?? null;
  // Consent is only asked for a notice this build can show (Phase 14).
  const noticeShown = isShippedNotice(noticeVersion);
  const [readingNotice, setReadingNotice] = useState(false);
  const navigate = useNavigate();
  // Phase 33: what was typed survives closing the page (never the code or the invite).
  const signupDraft = useSignupDraft();
  const [restored, setRestored] = useState(false);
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
      const appealToken = appealTokenOf(e);
      if (appealToken) {
        navigate('/appeal', { state: { appealToken } });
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

  if (faceSignup) {
    return (
      <div className="w-face-flow">
        <Suspense fallback={<Skeleton height={44} />}>
          <FaceSignup onBack={() => setFaceSignup(false)} />
        </Suspense>
      </div>
    );
  }

  if (state.step === 'signedOut') {
    return (
      <>
        <form
          aria-label={t('auth.title')}
          onSubmit={(event) => {
            event.preventDefault();
            if (!isEmail(email)) return setError(t('auth.email.invalid'));
            void run(() => auth.requestCode(email.trim(), { idCard }));
          }}
        >
          <StepIcon icon={Mail} />
          {endedNotice ? (
            <p className="w-notice" role="alert">
              {t(endedNotice)}
            </p>
          ) : null}
          <h2 className="w-title">{t(idCard ? 'auth.idCard.title' : 'auth.title')}</h2>
          {idCard ? <p className="w-muted">{t('auth.idCard.body')}</p> : null}
          <Input
            label={t(idCard ? 'auth.idCard.email' : 'auth.email.label')}
            type="email"
            autoComplete="email"
            placeholder={t('auth.email.placeholder')}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error}
            required
            autoFocus
          />
          <Button type="submit" block loading={busy}>
            {t('common.continue')}
          </Button>
          {faceOffered && !idCard ? (
            <Button
              type="button"
              variant="ghost"
              block
              onClick={() => {
                setFaceSignup(true);
                setError(null);
              }}
            >
              {/* Phase 31 (ADR 0144): no mention of a phone while the phone step is off. */}
              {config.data?.faceSignup?.phoneRequired === false
                ? t('auth.face.switchNoPhone')
                : t('auth.face.switch')}
            </Button>
          ) : null}
          {idCardOffered ? (
            <Button
              type="button"
              variant="ghost"
              block
              onClick={() => {
                setIdCard(!idCard);
                setError(null);
              }}
            >
              {t(idCard ? 'auth.idCard.back' : 'auth.idCard.switch')}
            </Button>
          ) : null}
          <p className="w-fineprint">{t('auth.welcome.terms')}</p>
        </form>
        {domainRefused && !idCard ? (
          <Slot
            name="auth.domainNotAllowed"
            render={(item) => <item.component email={email.trim()} />}
          />
        ) : null}
      </>
    );
  }

  if (state.step === 'codeSent') {
    return (
      <form
        aria-label={t('auth.code.title')}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isOtp(code)) return setError(t('auth.code.invalid'));
          void run(() => auth.verify({ email: state.email, code, idCard }));
        }}
      >
        <StepIcon icon={ShieldCheck} />
        <h2 className="w-title">{t('auth.code.title')}</h2>
        <p className="w-muted">{t('auth.code.sent', { email: state.email })}</p>
        <OtpInput
          label={t('auth.code.label')}
          value={code}
          onChange={setCode}
          error={error}
          autoFocus
          pasteLabel={t('auth.code.paste')}
        />
        <Button type="submit" block loading={busy}>
          {t('common.continue')}
        </Button>
        <Button
          variant="ghost"
          block
          onClick={() => void run(() => auth.requestCode(state.email, { idCard }))}
        >
          {t('auth.code.resend')}
        </Button>
        <Button
          variant="ghost"
          block
          onClick={() => {
            setCode('');
            setError(null);
            setState({ step: 'signedOut' });
            signupDraft.save({ step: 'signedOut' });
          }}
        >
          {t('auth.code.changeEmail')}
        </Button>
      </form>
    );
  }

  if (state.step === 'needsDetails') {
    return (
      <form
        aria-label={t('auth.signup.title')}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isIsoDate(birthDate) || !isAdult(birthDate, new Date())) {
            return setError(t('auth.signup.underage'));
          }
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
      >
        <StepIcon icon={Lock} />
        <h2 className="w-title">{t('auth.signup.title')}</h2>
        {/* Phase 24 (D8): the college comes from the verified email, read-only. */}
        {askName && !idCard && state.college ? (
          <p className="w-muted" role="note">
            {t('signup.verifiedAs', { college: state.college.shortName ?? state.college.name })}
          </p>
        ) : null}
        {askName ? (
          <Input
            label={t('signup.firstName.label')}
            hint={t('signup.firstName.hint')}
            autoComplete="given-name"
            maxLength={50}
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            required
          />
        ) : null}
        <Input
          label={t('auth.signup.birthDate')}
          hint={t('auth.signup.birthDate.hint')}
          type="date"
          value={birthDate}
          onChange={(event) => setBirthDate(event.target.value)}
          required
        />
        {idCard ? (
          <div className="v-field">
            <label className="v-field__label" htmlFor="signup-college">
              {t('auth.idCard.college')}
            </label>
            <select
              id="signup-college"
              className="v-input"
              value={collegeId}
              onChange={(event) => setCollegeId(event.target.value)}
            >
              <option value="">{t('auth.idCard.college.choose')}</option>
              {
                /** @type {{ id: string, name: string }[]} */ (
                  /** @type {any} */ (config.data)?.colleges ?? []
                ).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              }
            </select>
          </div>
        ) : null}
        <div className="v-field" hidden={idCard}>
          <label className="v-field__label" htmlFor="signup-grad-year">
            {t('auth.signup.gradYear')}
          </label>
          <select
            id="signup-grad-year"
            className="v-input"
            aria-describedby="signup-grad-year-hint"
            value={gradYear}
            onChange={(event) => setGradYear(Number(event.target.value))}
          >
            {gradYearChoices().map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
          <p id="signup-grad-year-hint" className="v-field__hint">
            {t('auth.signup.gradYear.hint')}
          </p>
        </div>
        {/* Phase 33: only for colleges that need an invite (and when the server asked for one). */}
        {idCard || state.inviteRequired !== false || inviteAsked ? (
          <Input
            label={t('auth.signup.invite')}
            hint={t('auth.signup.invite.hint')}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={24}
            value={inviteCode}
            onChange={(event) => setInviteCode(event.target.value)}
          />
        ) : null}
        <label className="w-check">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          <span>{t('auth.signup.consent', { version: noticeVersion ?? '—' })}</span>
        </label>
        {idCard ? (
          // Separate and explicit (DPDP; ADR 0032): never bundled with the notice consent.
          <label className="w-check">
            <input
              type="checkbox"
              checked={biometric}
              onChange={(event) => setBiometric(event.target.checked)}
            />
            <span>{t('auth.idCard.biometric')}</span>
          </label>
        ) : null}
        <Button type="button" variant="ghost" onClick={() => setReadingNotice(true)}>
          {t('auth.signup.readNotice')}
        </Button>
        <Modal
          open={readingNotice}
          onClose={() => setReadingNotice(false)}
          title={t('settings.privacy.title')}
        >
          {readingNotice ? (
            <Suspense fallback={<Skeleton height={120} />}>
              <PrivacyNoticeText version={noticeVersion} headingLevel={3} />
            </Suspense>
          ) : null}
        </Modal>
        {error ? (
          <p className="v-field__error" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" block loading={busy}>
          {t('auth.signup.submit')}
        </Button>
      </form>
    );
  }
  return null;
}

/** The round pink badge above each step's heading (decorative). @param {{ icon: import('react').ComponentType<any> }} props */
function StepIcon({ icon }) {
  return (
    <span className="w-step-icon" aria-hidden="true">
      <Icon icon={icon} size={24} />
    </span>
  );
}
