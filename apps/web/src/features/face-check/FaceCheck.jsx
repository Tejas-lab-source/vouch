// @ts-check
import { cameraHelpKey, errorKey, faceCheckSupport } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { lazy, Suspense, useState } from 'react';

const FaceLiveness = lazy(() => import('./FaceLiveness.jsx'));

/**
 * Phase 32: true on a phone-sized touch screen, where "Continue on your phone" makes no sense.
 */
function onPhone() {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(pointer: coarse) and (max-width: 899px)').matches
  );
}

/**
 * "A short live face check" (Phase 15A). With the real provider, AWS's liveness component
 * runs, then the server reads the result. With the development provider there is no camera
 * step: buttons stand in for the outcome, clearly labelled. Production refuses to start with
 * the development provider (`FACE_PROVIDER=dev`), so those buttons can never show there.
 *
 * Phase 30: a camera that is denied, missing, busy or in poor light gets plain help, and
 * "Continue on your phone" makes a one-time link to finish the check elsewhere.
 * @param {{
 *   start: () => Promise<{ faceCheckId: string, sessionId: string, provider: 'dev' | 'rekognition', credentials: any }>,
 *   finish: (input: { faceCheckId: string, simulate?: 'pass' | 'spoof' | 'other_face' }) => Promise<{ status: 'passed' | 'failed', attemptsLeftToday: number }>,
 *   onPassed: () => void,
 *   phoneLink?: () => Promise<{ url: string, expiresAt: string }>,
 * }} props
 */
export function FaceCheck({ start, finish, onPassed, phoneLink }) {
  const [started, setStarted] = useState(/** @type {any} */ (null));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(/** @type {string | null} */ (null));

  const begin = async () => {
    setMessage(null);
    // Phase 32: a browser that cannot run the check is told so before a session is spent.
    const unsupported = faceCheckSupport();
    if (unsupported) {
      setMessage(t(unsupported));
      return;
    }
    setBusy(true);
    try {
      setStarted(await start());
    } catch (e) {
      setMessage(t(errorKey(e, 'face')));
    } finally {
      setBusy(false);
    }
  };

  /** @param {'pass' | 'spoof' | 'other_face'} [simulate] */
  const done = async (simulate) => {
    setBusy(true);
    try {
      const result = await finish({
        faceCheckId: started.faceCheckId,
        ...(simulate ? { simulate } : {}),
      });
      setStarted(null);
      if (result.status === 'passed') onPassed();
      else setMessage(t('verify.face.failed', { left: result.attemptsLeftToday }));
    } catch (e) {
      setStarted(null);
      setMessage(t(errorKey(e, 'face')));
    } finally {
      setBusy(false);
    }
  };

  const makeLink = async () => {
    if (!phoneLink) return;
    try {
      setLink((await phoneLink()).url);
    } catch (e) {
      setMessage(t(errorKey(e, 'face')));
    }
  };

  if (!started) {
    return (
      <div>
        <p className="w-muted">{t('verify.face.body')}</p>
        <p className="w-muted">{t('face.camera.light')}</p>
        {message ? <p role="alert">{message}</p> : null}
        <Button block loading={busy} onClick={() => void begin()}>
          {t('verify.face.start')}
        </Button>
        {phoneLink && !onPhone() ? (
          link ? (
            <div role="status">
              <p className="w-muted">{t('face.continueOnPhone.body')}</p>
              <p>
                <a href={link}>{link}</a>
              </p>
            </div>
          ) : (
            <Button variant="ghost" block onClick={() => void makeLink()}>
              {t('face.continueOnPhone')}
            </Button>
          )
        ) : null}
      </div>
    );
  }
  if (started.provider === 'dev') {
    return (
      <div>
        <p className="w-muted">{t('verify.face.dev')}</p>
        <Button block loading={busy} onClick={() => void done('pass')}>
          {t('verify.face.devPass')}
        </Button>
        <Button variant="ghost" block onClick={() => void done('spoof')}>
          {t('verify.face.devSpoof')}
        </Button>
      </div>
    );
  }
  return (
    <Suspense fallback={<p aria-busy="true">{t('common.loading')}</p>}>
      <FaceLiveness
        start={started}
        onDone={() => void done()}
        onError={(error) => {
          setStarted(null);
          // A camera problem gets plain help; anything else the generic message. Never raw text.
          setMessage(t(cameraHelpKey(error) ?? 'verify.face.error'));
        }}
      />
    </Suspense>
  );
}
