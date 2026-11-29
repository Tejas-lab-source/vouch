// @ts-check
import { useConfig, useVerificationRequest } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';
import { Link } from 'react-router';
import { FaceCheck } from '../../features/face-check/FaceCheck.jsx';

/**
 * A moderator asked this student for a short live face check (Phase 15A, ADR 0035). The
 * biometric consent is given and recorded separately first; the check is matched against
 * the main profile photo. Passing shows the profile again.
 */
export function VerifyRequestPage() {
  const v = useVerificationRequest();
  const config = useConfig();
  const [agreed, setAgreed] = useState(false);
  const [consented, setConsented] = useState(false);
  const request = v.request.data?.request;
  if (request?.status === 'passed') {
    return (
      <main className="w-page">
        <p role="status">{t('verifyRequest.passed')}</p>
        <Link to="/">{t('common.continue')}</Link>
      </main>
    );
  }
  if (!v.open) {
    return (
      <main className="w-page">
        <Link to="/">{t('common.continue')}</Link>
      </main>
    );
  }
  const due = new Date(v.open.dueAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
  });
  return (
    <main className="w-page w-notice">
      <h1 className="w-title">{t('verifyRequest.title')}</h1>
      <p>{t('verifyRequest.body', { date: due })}</p>
      {consented ? (
        <FaceCheck
          start={() => v.startFace.mutateAsync()}
          finish={({ faceCheckId, simulate }) =>
            v.finishFace.mutateAsync({ id: faceCheckId, ...(simulate ? { simulate } : {}) })
          }
          onPassed={() => void v.refresh()}
        />
      ) : (
        <div>
          <label className="w-check">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
            />
            {t('verifyRequest.consent')}
          </label>
          {v.consent.isError ? <p role="alert">{t('common.error')}</p> : null}
          <Button
            block
            disabled={!agreed || !config.data}
            loading={v.consent.isPending}
            onClick={() =>
              v.consent.mutate(config.data?.privacyNoticeVersion ?? '', {
                onSuccess: () => setConsented(true),
              })
            }
          >
            {t('verifyRequest.start')}
          </Button>
        </div>
      )}
    </main>
  );
}
