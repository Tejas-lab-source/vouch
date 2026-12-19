// @ts-check
import { t } from '@vouch/i18n';
import { Card, ChevronRight, Icon, UsersRound } from '@vouch/ui-web';
import { Link } from 'react-router';

/** Settings → "Get club access" (Phase 15B; shown only while the `club.feed` flag is on). */
export function ClubAccessRow() {
  return (
    <Card as="section" aria-labelledby="s-clubs">
      <h2 id="s-clubs" className="w-subtitle w-subtitle--icon">
        <Icon icon={UsersRound} />
        {t('clubAccess.title')}
      </h2>
      <ul className="w-links">
        <li>
          <Link to="/club-access">
            <span>
              {t('clubAccess.row')}
              <br />
              <small className="w-muted">{t('clubAccess.rowHint')}</small>
            </span>
            <Icon icon={ChevronRight} size={20} />
          </Link>
        </li>
      </ul>
    </Card>
  );
}
