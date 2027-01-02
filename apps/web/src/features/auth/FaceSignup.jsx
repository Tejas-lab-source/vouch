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
import { Button, Input, Modal, OtpInput, Skeleton } from '@vouch/ui-web';
import { lazy, Suspense, useState } from 'react';

const PrivacyNoticeText = lazy(async () => ({
  default: (await import('../../entities/privacy-notice/PrivacyNoticeText.jsx')).PrivacyNoticeText,
}));

/** The steps, in order (the photo and live check follow on /verify after sign-up). */
const STEPS = /** @type {const} */ (['phone', 'email', 'details', 'photo', 'live']);
/** Phase 31 (ADR 0144): without the phone step (`faceSignup.phoneRequired: false`). */
const STEPS_NO_PHONE = /** @type {const} */ (['email', 'details', 'photo', 'live']);

/**
 * The progress step of a sign-up state.
 * @param {string} step @returns {'phone' | 'email' | 'details'}
 */
function faceStepOf(step) {
  if (step === 'signedOut' || step === 'phoneCodeSent') return 'phone';
  return step === 'needsDetails' ? 'details' : 'email';
}

/**
 * Phase 30 (ADR 0138): sign-up with a phone and a face, for students without a college email.
 * Its own chunk with its own strings (`@vouch/i18n/face`), loaded only when picked. A short
 * notice comes first; then phone → SMS code → any email → email code → details. The signup
 * ticket lives only in this component's state: never stored, never logged.
 * Phase 31 (ADR 0144): while `GET /v1/config` says `faceSignup.phoneRequired: false`, the phone
 * steps are skipped (notice → any email → email code → details) and no text mentions a phone
 * code. If the setting changes mid-sign-up, the flow follows the server: a refused phone step
 * continues without it, and a missing phone check goes back to the phone step.
 * @param {{ onBack: () => void }} props
 */
export function FaceSignup({ onBack }) {
  const { auth } = useServices();
  const config = useConfig();
  const [noticeRead, setNoticeRead] = useState(false);
  const [state, setState] = useState(/** @type {any} */ ({ step: 'signedOut' }));
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const countdown = useResendCountdown();
  const phoneRequired = config.data?.faceSignup?.phoneRequired !== false;
  const steps = phoneRequired ? STEPS : STEPS_NO_PHONE;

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

  const current = faceStepOf(state.step);
  const stepIndex = Math.max(0, /** @type {readonly string[]} */ (steps).indexOf(current));
  const progress = (
    <p className="w-muted" aria-live="polite">
      {t('face.progress', { n: stepIndex + 1, total: steps.length })} ·{' '}
      {t(`face.step.${steps.at(stepIndex) ?? 'email'}`)}
    </p>
  );

  // Without the phone step, the notice leads straight to the email.
  if (!noticeRead || (!phoneRequired && state.step === 'signedOut')) {
    return (
      <section aria-labelledby="face-notice-title">
        <h2 id="face-notice-title" className="w-title">
          {t('face.notice.title')}
        </h2>
        <p className="w-muted">{t(phoneRequired ? 'face.intro' : 'face.intro.noPhone')}</p>
        <p>{t(phoneRequired ? 'face.notice.body' : 'face.notice.body.noPhone')}</p>
        <NoticeLink version={config.data?.privacyNoticeVersion ?? null} />
        {error ? (
          <p className="v-field__error" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          block
          // Wait for the config: it decides whether the phone step comes first.
          loading={busy || config.isPending}
          onClick={() => {
            setNoticeRead(true);
            if (!phoneRequired) void run(() => auth.startFaceWithoutPhone());
          }}
        >
          {t('face.notice.continue')}
        </Button>
        <Button variant="ghost" block onClick={onBack}>
          {t('common.back')}
        </Button>
      </section>
    );
  }

  if (state.step === 'signedOut' || state.step === 'phoneCodeSent') {
    const sent = state.step === 'phoneCodeSent';
    return (
      <form
        aria-label={t('face.title')}
        onSubmit={(event) => {
          event.preventDefault();
          const e164 = normaliseIndianMobile(phone);
          if (!e164) return setError(t('face.phone.invalid'));
          if (!sent) {
            void run(() => auth.requestPhoneCode(e164)).then((ok) => ok && countdown.restart());
            return undefined;
          }
          if (!isOtp(code)) return setError(t('auth.code.invalid'));
          void run(() => auth.verifyPhoneCode(e164, code));
          return undefined;
        }}
      >
        <h2 className="w-title">{t('face.title')}</h2>
        {progress}
        <Input
          label={t('face.phone.label')}
          hint={t('face.phone.hint')}
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          error={sent ? null : error}
          disabled={sent}
          autoFocus
        />
        {sent ? (
          <>
            <p className="w-muted" role="status">
              {t('face.phone.sent', { phone: maskPhone(normaliseIndianMobile(phone) ?? '') })}
            </p>
            <OtpInput label={t('face.phone.code')} value={code} onChange={setCode} error={error} />
          </>
        ) : null}
        <Button type="submit" block loading={busy}>
          {sent ? t('common.continue') : t('face.phone.send')}
        </Button>
        {sent ? (
          <>
            <ResendButton
              left={countdown.left}
              onResend={() =>
                void run(() => auth.requestPhoneCode(normaliseIndianMobile(phone) ?? phone)).then(
                  (ok) => ok && countdown.restart(),
                )
              }
            />
            <Button
              type="button"
              variant="ghost"
              block
              onClick={() => {
                setState({ step: 'signedOut' });
                setCode('');
                setError(null);
              }}
            >
              {t('face.phone.edit')}
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" block onClick={onBack}>
            {t('common.back')}
          </Button>
        )}
      </form>
    );
  }

  if (state.step === 'faceEmail' || state.step === 'codeSent') {
    const sent = state.step === 'codeSent';
    return (
      <form
        aria-label={t('face.email.title')}
        onSubmit={(event) => {
          event.preventDefault();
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
      >
        <h2 className="w-title">{t('face.email.title')}</h2>
        {progress}
        {state.face.phone ? (
          <p className="w-muted" role="note">
            {t('face.email.phoneVerified', { phone: state.face.phone })}
          </p>
        ) : null}
        {sent ? (
          <>
            <p className="w-muted">{t('auth.code.sent', { email: state.email })}</p>
            <OtpInput
              label={t('auth.code.label')}
              value={code}
              onChange={setCode}
              error={error}
              pasteLabel={t('auth.code.paste')}
            />
          </>
        ) : (
          <>
            <p className="w-muted">{t('face.email.body')}</p>
            <Input
              label={t('auth.idCard.email')}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={error}
              required
              autoFocus
            />
          </>
        )}
        <Button type="submit" block loading={busy}>
          {t('common.continue')}
        </Button>
        {sent ? (
          <ResendButton
            left={countdown.left}
            onResend={() =>
              void run(() => auth.requestCode(state.email, { face: state.face })).then(
                (ok) => ok && countdown.restart(),
              )
            }
          />
        ) : null}
      </form>
    );
  }

  if (state.step === 'needsDetails') {
    return (
      <Details
        state={state}
        busy={busy}
        error={error}
        setError={setError}
        progress={progress}
        onSubmit={(signup) => void run(() => auth.verify({ ...state, face: state.face, signup }))}
      />
    );
  }
  return null;
}

/** @param {{ left: number, onResend: () => void }} props */
function ResendButton({ left, onResend }) {
  return (
    <Button type="button" variant="ghost" block disabled={left > 0} onClick={onResend}>
      {left > 0 ? t('face.resendIn', { seconds: left }) : t('face.resend')}
    </Button>
  );
}

/** "Read the privacy notice" in a dialog. @param {{ version: string | null }} props */
function NoticeLink({ version }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" onClick={() => setOpen(true)}>
        {t('face.notice.read')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('settings.privacy.title')}>
        {open ? (
          <Suspense fallback={<Skeleton height={120} />}>
            <PrivacyNoticeText version={version} headingLevel={3} />
          </Suspense>
        ) : null}
      </Modal>
    </>
  );
}

/**
 * First name, 18+, claimed college (internal: general pool only, never shown), graduation
 * year, invite code, notice consent and a separate biometric consent.
 * @param {{
 *   state: any, busy: boolean, error: string | null, setError: (e: string | null) => void,
 *   progress: import('react').ReactNode,
 *   onSubmit: (signup: { birthDate: string, firstName?: string, gradYear: number, inviteCode?: string, collegeId: string, biometricConsent: true, consent: { noticeVersion: string, purposes: string[] } }) => void,
 * }} props
 */
function Details({ busy, error, setError, progress, onSubmit }) {
  const config = useConfig();
  const [firstName, setFirstName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [gradYear, setGradYear] = useState(() => gradYearChoices().at(1) ?? 2028);
  const [inviteCode, setInviteCode] = useState('');
  const [consent, setConsent] = useState(false);
  const [biometric, setBiometric] = useState(false);
  const noticeVersion = config.data?.privacyNoticeVersion ?? null;
  const colleges = /** @type {{ id: string, name: string }[]} */ (
    /** @type {any} */ (config.data)?.colleges ?? []
  );
  return (
    <form
      aria-label={t('auth.signup.title')}
      onSubmit={(event) => {
        event.preventDefault();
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
    >
      <h2 className="w-title">{t('auth.signup.title')}</h2>
      {progress}
      <Input
        label={t('signup.firstName.label')}
        hint={t('signup.firstName.hint')}
        autoComplete="given-name"
        maxLength={50}
        value={firstName}
        onChange={(event) => setFirstName(event.target.value)}
        required
      />
      <Input
        label={t('auth.signup.birthDate')}
        hint={t('auth.signup.birthDate.hint')}
        type="date"
        value={birthDate}
        onChange={(event) => setBirthDate(event.target.value)}
        required
      />
      <div className="v-field">
        <label className="v-field__label" htmlFor="face-college">
          {t('face.details.college')}
        </label>
        <select
          id="face-college"
          className="v-input"
          aria-describedby="face-college-hint"
          value={collegeId}
          onChange={(event) => setCollegeId(event.target.value)}
        >
          <option value="">{t('auth.idCard.college.choose')}</option>
          {colleges.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <p id="face-college-hint" className="v-field__hint">
          {t('face.details.collegeHint')}
        </p>
      </div>
      <div className="v-field">
        <label className="v-field__label" htmlFor="face-grad-year">
          {t('face.details.gradYear')}
        </label>
        <select
          id="face-grad-year"
          className="v-input"
          value={gradYear}
          onChange={(event) => setGradYear(Number(event.target.value))}
        >
          {gradYearChoices().map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </div>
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
      <label className="w-check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{t('auth.signup.consent', { version: noticeVersion ?? '—' })}</span>
      </label>
      {/* Separate and explicit (DPDP; ADR 0032): never bundled with the notice consent. */}
      <label className="w-check">
        <input
          type="checkbox"
          checked={biometric}
          onChange={(e) => setBiometric(e.target.checked)}
        />
        <span>{t('face.details.biometric')}</span>
      </label>
      <NoticeLink version={noticeVersion} />
      <p className="w-muted">{t('face.details.next')}</p>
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
