// @ts-check
import { errorKey } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { lazy, Suspense, useState } from 'react';

const FaceLiveness = lazy(() => import('./FaceLiveness.jsx'));

/**
 * "A short live face check" (Phase 15A). With the real provider, AWS's liveness component
 * runs, then the server reads the result. With the development provider there is no camera
 * step: buttons stand in for the outcome, clearly labelled.
 * @param {{
 *   start: () => Promise<{ faceCheckId: string, sessionId: string, provider: 'dev' | 'rekognition', credentials: any }>,
 *   finish: (input: { faceCheckId: string, simulate?: 'pass' | 'spoof' | 'other_face' }) => Promise<{ status: 'passed' | 'failed', attemptsLeftToday: number }>,
 *   onPassed: () => void,
 * }} props
 */
export function FaceCheck({ start, finish, onPassed }) {
  const [started, setStarted] = useState(/** @type {any} */ (null));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);

  const begin = async () => {
    setBusy(true);
    setMessage(null);
    try {
      setStarted(await start());
    } catch (e) {
      setMessage(t(errorKey(e)));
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
      setMessage(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  if (!started) {
    return (
      <div>
        <p className="w-muted">{t('verify.face.body')}</p>
        {message ? <p role="alert">{message}</p> : null}
        <Button block loading={busy} onClick={() => void begin()}>
          {t('verify.face.start')}
        </Button>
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
        onError={() => {
          setStarted(null);
          setMessage(t('verify.face.error'));
        }}
      />
    </Suspense>
  );
}
