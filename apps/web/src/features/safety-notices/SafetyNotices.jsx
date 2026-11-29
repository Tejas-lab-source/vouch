// @ts-check
import { useVerificationRequest, useWarnings } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { Link } from 'react-router';

/**
 * Phase 15A (ADR 0035): a moderator's warning (until acknowledged) and an open request for a
 * live face check, above every signed-in screen.
 */
export function SafetyNotices() {
  const { pending, acknowledge } = useWarnings();
  const { open } = useVerificationRequest();
  const warning = pending.at(0);
  if (!warning && !open) return null;
  return (
    <>
      {open ? (
        <div className="w-safety-notice" role="status">
          <p>{t('verifyRequest.banner')}</p>
          <Link className="v-button v-button--primary" to="/verify/request">
            {t('verifyRequest.start')}
          </Link>
        </div>
      ) : null}
      {warning ? (
        <div className="w-safety-notice" role="alert">
          <strong>{t('warning.title')}</strong>
          <p>{warning.reason}</p>
          <Button
            variant="secondary"
            loading={acknowledge.isPending}
            onClick={() => acknowledge.mutate(warning.warningId)}
          >
            {t('warning.ack')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
