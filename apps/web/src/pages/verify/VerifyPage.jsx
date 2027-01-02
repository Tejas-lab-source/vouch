// @ts-check
import { isOtp } from '@vouch/domain';
import {
  errorKey,
  faceSignupDone,
  faceSignupSteps,
  isActivating,
  nextVerificationStep,
  safeReturnTo,
  useSession,
  useVerification,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, OtpInput, Skeleton, Wordmark } from '@vouch/ui-web';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FaceCheck } from '../../features/face-check/FaceCheck.jsx';
import { GRIEVANCE_EMAIL } from '../../shared/config/index.js';

/** Phase 32: the step names a face sign-up shows after its count ("Step 3 of 4 · Photo"). */
/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const FACE_STEP_NAME = new Map(
  /** @type {const} */ ([
    ['phone', 'face.step.phone'],
    ['email', 'face.step.email'],
    ['details', 'face.step.details'],
    ['reference', 'face.step.photo'],
    ['face', 'face.step.live'],
  ]),
);

/**
 * Path 2 (Phase 15A, ADR 0032): the steps after a student-ID sign-up, in the server's order:
 * phone, reference photo, a short live face check, the ID's front and back, then review.
 */
export function VerifyPage() {
  const v = useVerification();
  const { signOut } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Where to go after the check (for example Settings → Privacy); never an outside address.
  const returnTo = safeReturnTo(params.get('returnTo'));
  // Phase 30: `?upgrade=1` is a face-verified member adding a student ID (a fresh live check,
  // then the ID). A face sign-up (the status has `accountCheck`) stops after the live check.
  const upgrade = params.get('upgrade') === '1';
  const step = nextVerificationStep(v.status.data, { upgrade });
  const faceSignup = v.status.data?.accountCheck !== undefined;
  // Phase 31 (ADR 0144): a face sign-up continues the sign-up's count (photo, then live check);
  // made without the phone step, it has one step fewer and never shows the phone step.
  const steps = upgrade
    ? /** @type {const} */ (['face', 'id'])
    : faceSignup
      ? faceSignupSteps(v.status.data)
      : /** @type {const} */ (['phone', 'reference', 'face', 'id']);
  const index = /** @type {readonly string[]} */ (steps).indexOf(step);
  // Phase 32: a face sign-up waits either for a moment (activation after a passed check) or for a
  // person (held for review); neither involves a student ID.
  const faceWaiting = faceSignup && !upgrade && step === 'waiting';
  const activating = faceWaiting && isActivating(v.status.data);
  // A face sign-up that is now active enters the app (onboarding next), with fresh queries.
  const enter = faceSignupDone(v.status.data, { upgrade });
  useEffect(() => {
    if (!enter) return;
    void v.enterApp().then(() => navigate(returnTo ?? '/', { replace: true }));
  }, [enter]);
  return (
    <main className="w-page w-auth w-auth--solo">
      <div className="w-auth__wordmark">
        <Wordmark height={32} />
      </div>
      <section className="w-auth__card" aria-labelledby="verify-title">
        <h1 id="verify-title" className="w-title">
          {t(faceSignup && !upgrade ? 'face.verify.title' : 'verify.title')}
        </h1>
        {index >= 0 ? (
          <p className="w-muted">
            {t('verify.progress', { n: index + 1, total: steps.length })}
            {faceSignup && !upgrade && FACE_STEP_NAME.has(step)
              ? ` · ${t(FACE_STEP_NAME.get(step) ?? 'face.step.live')}`
              : null}
          </p>
        ) : null}
        {step === 'loading' ? <Skeleton height={44} /> : null}
        {step === 'phone' ? <PhoneStep v={v} /> : null}
        {step === 'reference' ? <ReferenceStep v={v} camera={faceSignup} /> : null}
        {step === 'face' || step === 'rejected' ? (
          <>
            {step === 'rejected' ? <p role="alert">{t('verify.rejected')}</p> : null}
            <h2 className="w-subtitle">{t('verify.face.title')}</h2>
            <FaceCheck
              start={() => v.startFace.mutateAsync()}
              finish={({ faceCheckId, simulate }) =>
                v.finishFace.mutateAsync({ id: faceCheckId, ...(simulate ? { simulate } : {}) })
              }
              onPassed={() => {
                if (returnTo) navigate(returnTo);
              }}
              phoneLink={() => v.webLink.mutateAsync()}
            />
          </>
        ) : null}
        {step === 'id' ? <IdStep v={v} /> : null}
        {step === 'waiting' && !faceWaiting ? (
          <p role="status">{t(upgrade ? 'student.idWaiting' : 'verify.waiting')}</p>
        ) : null}
        {activating ? (
          <div role="status" aria-busy="true">
            <p>{t('face.verify.activating')}</p>
            <Skeleton height={44} />
          </div>
        ) : null}
        {faceWaiting && !activating ? (
          <div>
            <p role="status">{t('face.verify.held')}</p>
            <p className="w-muted">
              <a href={`mailto:${GRIEVANCE_EMAIL}`}>
                {t('face.verify.help', { email: GRIEVANCE_EMAIL })}
              </a>
            </p>
            <Button variant="secondary" block onClick={() => void signOut()}>
              {t('common.signOut')}
            </Button>
          </div>
        ) : null}
        {step === 'done' ? (
          <p role="status">{t(enter ? 'face.verify.done' : 'verify.done')}</p>
        ) : null}
        {returnTo ? <Link to={returnTo}>{t('privacy.verifyBack')}</Link> : null}
      </section>
    </main>
  );
}

/** @param {{ v: ReturnType<typeof useVerification> }} props */
function PhoneStep({ v }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const sent = v.sendPhoneCode.isSuccess;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const onError = (/** @type {unknown} */ err) => setError(t(errorKey(err, 'face')));
        if (!sent) v.sendPhoneCode.mutate(phone, { onError });
        else if (!isOtp(code)) setError(t('auth.code.invalid'));
        else v.confirmPhone.mutate({ phone, code }, { onError });
      }}
    >
      <h2 className="w-subtitle">{t('verify.phone.title')}</h2>
      <Input
        label={t('verify.phone.label')}
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={sent ? null : error}
        disabled={sent}
      />
      {sent ? (
        <OtpInput label={t('verify.phone.code')} value={code} onChange={setCode} error={error} />
      ) : null}
      <Button type="submit" block loading={v.sendPhoneCode.isPending || v.confirmPhone.isPending}>
        {sent ? t('common.continue') : t('verify.phone.send')}
      </Button>
    </form>
  );
}

/**
 * @param {{ label: string, onFile: (file: File) => void, hint?: string, camera?: boolean }} props
 * Phase 32: `camera` opens the front camera on phones (the photo is of the person's face).
 */
function FilePicker({ label, onFile, hint, camera = false }) {
  const id = useId();
  return (
    <div className="v-field">
      <label className="v-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        {...(camera ? { capture: 'user' } : {})}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
        }}
      />
      {hint ? <p className="v-field__hint">{hint}</p> : null}
    </div>
  );
}

/**
 * The reference photo. Phase 32: a preview shows the chosen photo before it is sent.
 * @param {{ v: ReturnType<typeof useVerification>, camera?: boolean }} props
 */
function ReferenceStep({ v, camera = false }) {
  const [file, setFile] = useState(/** @type {File | null} */ (null));
  const [preview, setPreview] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== 'function') return undefined;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (file) v.uploadReference.mutate(file);
      }}
    >
      <h2 className="w-subtitle">{t('verify.reference.title')}</h2>
      <FilePicker
        label={t('verify.reference.label')}
        hint={t('verify.reference.hint')}
        onFile={setFile}
        camera={camera}
      />
      {preview ? <img className="w-photo-preview" src={preview} alt="" /> : null}
      {v.uploadReference.isError ? (
        <p role="alert">{t(errorKey(v.uploadReference.error))}</p>
      ) : null}
      <Button type="submit" block disabled={!file} loading={v.uploadReference.isPending}>
        {t('common.continue')}
      </Button>
    </form>
  );
}

/** @param {{ v: ReturnType<typeof useVerification> }} props */
function IdStep({ v }) {
  const [front, setFront] = useState(/** @type {File | null} */ (null));
  const [back, setBack] = useState(/** @type {File | null} */ (null));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (front && back) v.uploadId.mutate({ front, back });
      }}
    >
      <h2 className="w-subtitle">{t('verify.id.title')}</h2>
      <FilePicker label={t('verify.id.front')} onFile={setFront} />
      <FilePicker label={t('verify.id.back')} onFile={setBack} hint={t('verify.id.hint')} />
      {v.uploadId.isError ? <p role="alert">{t(errorKey(v.uploadId.error))}</p> : null}
      <Button type="submit" block disabled={!front || !back} loading={v.uploadId.isPending}>
        {t('verify.id.submit')}
      </Button>
    </form>
  );
}
