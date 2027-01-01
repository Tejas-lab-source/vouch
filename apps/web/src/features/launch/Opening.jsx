// @ts-check
import { useOpening } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useNavigate } from 'react-router';

/**
 * Phase 33, Stage 6: the college is not open yet. A countdown to the opening date (set by an
 * admin), and a way to finish the profile meanwhile. Discover opens by itself at zero.
 */
export function OpeningCountdown() {
  const { opensAt, left } = useOpening();
  const navigate = useNavigate();
  if (!opensAt) return null;
  const parts = /** @type {const} */ ([
    [left.days, 'simple.opening.days'],
    [left.hours, 'simple.opening.hours'],
    [left.minutes, 'simple.opening.minutes'],
    [left.seconds, 'simple.opening.seconds'],
  ]);
  return (
    <section className="w-opening" aria-labelledby="opening-title">
      <h2 id="opening-title" className="w-title">
        {t('simple.opening.title')}
      </h2>
      <ol className="w-opening__count" aria-label={opensAt.toLocaleString()}>
        {parts.map(([value, key]) => (
          <li key={key}>
            <strong>{String(value).padStart(2, '0')}</strong>
            <span>{t(key)}</span>
          </li>
        ))}
      </ol>
      <p className="w-muted">{t('simple.opening.body')}</p>
      <Button variant="secondary" onClick={() => navigate('/profile')}>
        {t('simple.opening.finish')}
      </Button>
    </section>
  );
}
