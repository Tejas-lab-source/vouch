// @ts-check
import { useGossipConsent } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Toast } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * The one-time Gossip consent screen (ADR 0072), shown before the first post. The text is the
 * exact line the owner set; the version is stored with the consent.
 * @param {{ consentVersion: string }} props
 */
export function GossipConsent({ consentVersion }) {
  const { give } = useGossipConsent();
  const [agreed, setAgreed] = useState(false);
  const id = useId();
  return (
    <Card as="section" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`} className="w-subtitle">
        {t('gossip.consent.title')}
      </h2>
      <p className="w-gossip-consent">{t('gossip.consent.line')}</p>
      <p className="w-muted">{t('gossip.consent.draft')}</p>
      <label className="w-check">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>{t('gossip.consent.agree')}</span>
      </label>
      <Button
        disabled={!agreed}
        loading={give.isPending}
        onClick={() => give.mutate(consentVersion)}
      >
        {t('gossip.consent.agree')}
      </Button>
      {give.isError ? <Toast tone="error" message={t('gossip.consent.failed')} /> : null}
    </Card>
  );
}
