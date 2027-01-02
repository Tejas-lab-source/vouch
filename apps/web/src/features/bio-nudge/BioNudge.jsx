// @ts-check
import { useBioNudge } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card } from '@vouch/ui-web';
import { useNavigate } from 'react-router';

/**
 * Phase 33 (Stage 3): a gentle "add a bio" card after the first match. Optional, never blocks,
 * and "Not now" hides it on this device. Shown only with `onboarding.simple.v1`.
 * @param {{ hasMatch: boolean }} props
 */
export function BioNudge({ hasMatch }) {
  const nudge = useBioNudge(hasMatch);
  const navigate = useNavigate();
  if (!nudge.show) return null;
  return (
    <Card as="section" className="w-bio-nudge" aria-label={t('simple.bioNudge.title')}>
      <strong>{t('simple.bioNudge.title')}</strong>
      <p>{t('simple.bioNudge.body')}</p>
      <div className="w-row">
        <Button onClick={() => navigate('/profile#bio')}>{t('simple.bioNudge.action')}</Button>
        <Button variant="ghost" onClick={nudge.dismiss}>
          {t('simple.bioNudge.dismiss')}
        </Button>
      </div>
    </Card>
  );
}
