// @ts-check
import { useNoticeConsent } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal, Skeleton, Toast } from '@vouch/ui-web';
import { lazy, Suspense, useState } from 'react';

// The notice text is loaded only when it has to be shown (ADR 0047: it is not in the first JS).
const PrivacyNoticeText = lazy(async () => ({
  default: (await import('../../entities/privacy-notice/PrivacyNoticeText.jsx')).PrivacyNoticeText,
}));

/**
 * Phase 15B (owner decision D10): when the privacy notice changed since I agreed, show the new
 * one once and record my agreement. Nothing else is asked; closing asks again next time.
 */
export function NoticeConsentGate() {
  const { state, accept } = useNoticeConsent();
  const [later, setLater] = useState(false);
  const data = state.data;
  if (!data?.needed || later) return null;
  return (
    <Modal open onClose={() => setLater(true)} title={t('notice.updated.title')}>
      <p>{t('notice.updated.body')}</p>
      <div className="w-notice-scroll" tabIndex={0}>
        <Suspense fallback={<Skeleton height={120} />}>
          <PrivacyNoticeText version={data.current} headingLevel={3} />
        </Suspense>
      </div>
      {accept.isError ? <Toast message={t('common.error')} tone="error" /> : null}
      <Button loading={accept.isPending} onClick={() => accept.mutate(data.current)}>
        {t('notice.updated.accept')}
      </Button>
    </Modal>
  );
}
