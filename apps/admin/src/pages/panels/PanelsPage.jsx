// @ts-check
import { adminListPanels } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Icon, ListItem, LogOut, Skeleton, Wordmark } from '@vouch/ui-web';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ExperimentStart } from '../../features/experiment-start/ExperimentStart.jsx';
import { LawfulRequest } from '../../features/lawful-request/LawfulRequest.jsx';
import { RadarAreas } from '../../features/radar-areas/RadarAreas.jsx';
import { MeetPlaces } from '../../features/meet-places/MeetPlaces.jsx';
import { UserLookup } from '../../features/user-lookup/UserLookup.jsx';
import { PanelView } from '../../widgets/panel/PanelView.jsx';
import { panelIcon } from '../../widgets/panel-nav/panelIcons.js';

const LOOKUP = 'users.lookup';
const LAWFUL = 'lawful.record';
const EXPERIMENT = 'experiment.start';
const RADAR_AREAS = 'radar.areas';
const MEET_PLACES = 'meet.places';
/** The sidebar's section order (the existing section tags). */
const GROUPS = [
  'identity',
  'safety',
  'discovery',
  'chat',
  'gossip',
  'events',
  'clubs',
  'search',
  'radar',
  'admin',
];

/**
 * @template {{ module: string }} T
 * @param {T[]} entries
 * @returns {[string, T[]][]}
 */
function groupEntries(entries) {
  /** @type {Map<string, T[]>} */
  const groups = new Map();
  for (const entry of entries)
    groups.set(entry.module, [...(groups.get(entry.module) ?? []), entry]);
  const rank = (/** @type {string} */ g) =>
    GROUPS.includes(g) ? GROUPS.indexOf(g) : GROUPS.length;
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

/**
 * The console: the panels this staff member may use (`GET /v1/admin/panels`, filtered by role
 * on the server), each rendered generically, plus user lookup.
 * @param {{ client: import('@vouch/api-client').ApiClient, staff: { displayName: string, role: 'moderator' | 'admin' }, onSignOut: () => void }} props
 */
export function PanelsPage({ client, staff, onSignOut }) {
  const panels = useQuery({
    queryKey: ['admin', 'panels'],
    queryFn: () => adminListPanels(client),
  });
  const [selected, setSelected] = useState(/** @type {string | null} */ (null));
  const items = /** @type {import('../../widgets/panel/PanelView.jsx').Panel[]} */ (
    panels.data?.items ?? []
  );
  const panel = items.find((p) => p.id === selected) ?? null;
  const entries = [
    ...items.map((p) => ({ id: p.id, title: p.title, module: p.module })),
    { id: LOOKUP, title: t('admin.users.title'), module: 'identity' },
    ...(staff.role === 'admin'
      ? [
          { id: LAWFUL, title: t('admin.lawful.title'), module: 'admin' },
          { id: EXPERIMENT, title: t('admin.experiment.title'), module: 'discovery' },
          { id: RADAR_AREAS, title: t('admin.radarAreas.title'), module: 'radar' },
          { id: MEET_PLACES, title: t('admin.meet.title'), module: 'chat' },
        ]
      : []),
  ];
  return (
    <div className="a-shell">
      <header className="a-header">
        <span className="a-brand">
          <Wordmark height={18} />
          <strong>{t('admin.title')}</strong>
        </span>
        <span className="a-muted">
          {staff.displayName} ({staff.role})
        </span>
        <Button variant="ghost" icon={LogOut} onClick={onSignOut}>
          {t('common.signOut')}
        </Button>
      </header>
      <nav className="a-nav" aria-label={t('admin.panels.title')}>
        {panels.isPending ? <Skeleton height={44} /> : null}
        {panels.isSuccess && items.length === 0 ? <p>{t('admin.panels.empty')}</p> : null}
        {/* Phase 28 (spec section 8): grouped by section, each entry with its 16 px icon. */}
        {groupEntries(entries).map(([group, list]) => (
          <div key={group} className="a-nav__group" role="group" aria-labelledby={`nav-${group}`}>
            <p id={`nav-${group}`} className="a-nav__label">
              {group}
            </p>
            {list.map((entry) => (
              <ListItem
                key={entry.id}
                title={entry.title}
                leading={<Icon icon={panelIcon(entry.id, entry.module)} size={16} />}
                onClick={() => setSelected(entry.id)}
              />
            ))}
          </div>
        ))}
      </nav>
      <main className="a-main">
        {selected === LOOKUP ? <UserLookup client={client} role={staff.role} /> : null}
        {panel ? (
          <PanelView key={panel.id} client={client} panel={panel} role={staff.role} />
        ) : null}
        {selected === LAWFUL ? <LawfulRequest client={client} /> : null}
        {selected === EXPERIMENT ? <ExperimentStart client={client} /> : null}
        {selected === RADAR_AREAS ? <RadarAreas client={client} /> : null}
        {selected === MEET_PLACES ? <MeetPlaces client={client} /> : null}
        {!panel &&
        selected !== LOOKUP &&
        selected !== LAWFUL &&
        selected !== EXPERIMENT &&
        selected !== RADAR_AREAS &&
        selected !== MEET_PLACES ? (
          <EmptyState title={t('admin.panels.choose')} />
        ) : null}
      </main>
    </div>
  );
}
