// @ts-check
import { useSession, useWithdrawBiometric } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Withdraw the live face check consent (Phase 15A, ADR 0032), with a warning first (owner
 * decision). A student-ID account is signed out and verifies again.
 */
export function WithdrawBiometric() {
  const [open, setOpen] = useState(false);
  const withdraw = useWithdrawBiometric();
  const { signOut } = useSession();
  return (
    <section>
      <h2 className="w-subtitle">{t('settings.biometric.title')}</h2>
      <p>{t('settings.biometric.body')}</p>
      {withdraw.isSuccess ? <p role="status">{t('settings.biometric.done')}</p> : null}
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('settings.biometric.withdraw')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('settings.biometric.withdraw')}>
        <p>{t('settings.biometric.warning')}</p>
        {withdraw.isError ? <p role="alert">{t('common.error')}</p> : null}
        <div className="w-row">
          <Button
            variant="danger"
            loading={withdraw.isPending}
            onClick={() =>
              withdraw.mutate(undefined, {
                onSuccess: (result) => {
                  setOpen(false);
                  if (result.reverify) void signOut();
                },
              })
            }
          >
            {t('settings.biometric.confirm')}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
