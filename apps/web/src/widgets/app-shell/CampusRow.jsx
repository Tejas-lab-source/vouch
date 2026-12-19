// @ts-check
import { useGossipName, useSlotItems } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Icon } from '@vouch/ui-web';
import { Link } from 'react-router';
import { CAMPUS_TABS, TAB_ICONS } from './AppShell.jsx';

/**
 * The Campus row at the top of Feed on phones (Phase 28, C4): Radar, Gossip, Events and Search,
 * whichever are on. Hidden on wide screens, where the side rail lists every tab.
 */
export function CampusRow() {
  const tabs = useSlotItems('home.tabs').filter((tab) => CAMPUS_TABS.has(tab.id));
  const gossipName = useGossipName();
  if (tabs.length === 0) return null;
  return (
    <nav className="w-campus-row" aria-label={t('nav.campus')}>
      <ul>
        {tabs.map((tab) => {
          const glyph = TAB_ICONS.get(tab.id);
          return (
            <li key={tab.id}>
              <Link to={/** @type {string} */ (tab.props?.path)} className="w-campus-row__link">
                {glyph ? <Icon icon={glyph} /> : null}
                <span>
                  {tab.id === 'gossip' ? gossipName : t(/** @type {any} */ (tab.props?.labelKey))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
